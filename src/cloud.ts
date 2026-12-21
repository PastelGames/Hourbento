// The account backend (Supabase). Sync is off unless the app was built with
// VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see .env.example).

import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useRef, useState } from "react";
import * as db from "./db";
import { forgetAccount, startSync, type Remote, type Row, type SyncStatus } from "./sync";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "planner-auth" },
      })
    : null;

const PAGE = 1000;

function remoteFor(sb: SupabaseClient): Remote {
  return {
    async pull(since) {
      const out: Row[] = [];
      for (let from = 0; ; from += PAGE) {
        let q = sb.from("kv").select("key,value,client_ts,server_ts").order("server_ts").order("key").range(from, from + PAGE - 1);
        if (since) q = q.gt("server_ts", since);
        const { data, error } = await q;
        if (error) throw new Error(error.message);
        out.push(...(data as Row[]));
        if (data.length < PAGE) return out;
      }
    },
    async push(rows) {
      const { error } = await sb.rpc("put_kv", { rows });
      if (error) throw new Error(error.message);
    },
  };
}

/** Sign-in state plus the running sync. */
export function useAccount() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!supabase);
  const [status, setStatus] = useState<SyncStatus>({ state: "off" });
  const sync = useRef<ReturnType<typeof startSync> | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    const sb = supabase;
    if (!sb || !userId) {
      setStatus({ state: "off" });
      return;
    }
    const s = startSync({
      remote: remoteFor(sb),
      userId,
      onStatus: setStatus,
      listen: (poke) => {
        const ch = sb
          .channel(`kv:${userId}`)
          .on("postgres_changes", { event: "*", schema: "public", table: "kv", filter: `user_id=eq.${userId}` }, poke)
          .subscribe();
        return () => void sb.removeChannel(ch);
      },
    });
    sync.current = s;
    return () => {
      s.stop();
      sync.current = null;
    };
  }, [userId]);

  return {
    configured: !!supabase,
    ready,
    email: session?.user.email ?? null,
    status,
    syncNow: () => sync.current?.now(),

    async signInWithPassword(email: string, password: string) {
      const { error } = await supabase!.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
    },
    /** Create an account. Needs "Confirm email" off in Supabase when no email sender is set up. */
    async signUp(email: string, password: string) {
      const { data, error } = await supabase!.auth.signUp({ email, password });
      if (error) throw new Error(error.message);
      if (!data.session) {
        throw new Error(
          'Account created, but Supabase wants the email confirmed first. Turn off "Confirm email" (Authentication → Sign In / Providers → Email), then sign in.',
        );
      }
    },

    /** Email a one-time sign-in code (needs a custom email sender; not used by the UI yet). */
    async sendCode(email: string) {
      const { error } = await supabase!.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) throw new Error(error.message);
    },
    async verifyCode(email: string, token: string) {
      const { error } = await supabase!.auth.verifyOtp({ email, token, type: "email" });
      if (error) throw new Error(error.message);
    },

    /** Sign out; optionally also remove the synced plans from this device. */
    async signOut(removeLocal: boolean) {
      sync.current?.stop();
      await supabase!.auth.signOut({ scope: "local" });
      // Keeping the plans: remember the account, so signing back in uploads
      // what changed meanwhile instead of starting over.
      if (removeLocal) {
        if (userId) forgetAccount(userId);
        db.clearSynced();
      }
    },

    /** Permanently delete the account and everything stored in it. */
    async deleteAccount() {
      const { error } = await supabase!.rpc("delete_account");
      if (error) throw new Error(error.message);
      sync.current?.stop();
      if (userId) forgetAccount(userId);
      await supabase!.auth.signOut({ scope: "local" });
    },
  };
}

export type Account = ReturnType<typeof useAccount>;
