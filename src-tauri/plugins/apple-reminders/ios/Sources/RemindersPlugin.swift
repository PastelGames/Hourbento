import EventKit
import SwiftRs
import Tauri
import UIKit
import WebKit

/// One open reminder, as Hourbento's task import wants it.
struct OpenReminder: Encodable {
  let id: String
  let title: String
  let list: String
  /// EventKit's 0 (none) or 1–9 (1 = highest).
  let priority: Int
  var notes: String?
  var url: String?
  /// Day key, "2026-12-28", in the device's time zone.
  var due: String?
  /// Minutes from midnight, when the reminder has a time.
  var dueTime: Int?
  var repeats: RepeatRule?
}

/// The reminder's (first) repeat rule.
struct RepeatRule: Encodable {
  /// "daily", "weekly", "monthly" or "yearly"
  let frequency: String
  let interval: Int
  /// Weekdays for a weekly rule, 1 = Sunday … 7 = Saturday.
  var days: [Int]?
  /// The rule has parts Hourbento can't express: days of the month, "2nd Monday", an end…
  var specific: Bool
}

struct FetchResponse: Encodable {
  let reminders: [OpenReminder]
}

class RemindersPlugin: Plugin {
  let store = EKEventStore()

  /// Asks for access the first time, then returns every open reminder in every list.
  @objc public func fetchOpen(_ invoke: Invoke) {
    let then: (Bool, Error?) -> Void = { granted, error in
      if let error = error {
        invoke.reject(error.localizedDescription)
        return
      }
      guard granted else {
        invoke.reject("Hourbento isn't allowed to read your reminders. Allow it in Settings → Apps → Hourbento → Reminders.")
        return
      }
      self.fetch(invoke)
    }
    if #available(iOS 17.0, *) {
      store.requestFullAccessToReminders(completion: then)
    } else {
      store.requestAccess(to: .reminder, completion: then)
    }
  }

  private func fetch(_ invoke: Invoke) {
    let predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: nil)
    store.fetchReminders(matching: predicate) { found in
      let items = (found ?? []).map { r -> OpenReminder in
        var item = OpenReminder(
          id: r.calendarItemExternalIdentifier ?? r.calendarItemIdentifier,
          title: r.title ?? "",
          list: r.calendar?.title ?? "",
          priority: r.priority
        )
        if let notes = r.notes, !notes.isEmpty { item.notes = notes }
        item.url = r.url?.absoluteString
        if let c = r.dueDateComponents {
          let cal = Calendar.current
          if c.hour != nil, let date = cal.date(from: c) {
            // a timed reminder may carry its own time zone: show it at our local time
            let local = cal.dateComponents([.year, .month, .day, .hour, .minute], from: date)
            item.due = Self.dayKey(local.year, local.month, local.day)
            item.dueTime = (local.hour ?? 0) * 60 + (local.minute ?? 0)
          } else {
            // all-day: the date as written, whatever the time zone
            item.due = Self.dayKey(c.year, c.month, c.day)
          }
        }
        if let rule = r.recurrenceRules?.first { item.repeats = Self.repeatRule(rule) }
        return item
      }
      invoke.resolve(FetchResponse(reminders: items))
    }
  }

  private static func repeatRule(_ rule: EKRecurrenceRule) -> RepeatRule {
    let frequency: String
    switch rule.frequency {
    case .daily: frequency = "daily"
    case .weekly: frequency = "weekly"
    case .monthly: frequency = "monthly"
    case .yearly: frequency = "yearly"
    @unknown default: frequency = "daily"
    }
    let weekdays = rule.daysOfTheWeek ?? []
    let specific = rule.recurrenceEnd != nil
      || weekdays.contains { $0.weekNumber != 0 }
      || !(rule.daysOfTheMonth ?? []).isEmpty
      || !(rule.monthsOfTheYear ?? []).isEmpty
      || !(rule.weeksOfTheYear ?? []).isEmpty
      || !(rule.daysOfTheYear ?? []).isEmpty
      || !(rule.setPositions ?? []).isEmpty
      || (rule.frequency != .weekly && !weekdays.isEmpty)
    var out = RepeatRule(frequency: frequency, interval: max(1, rule.interval), specific: specific)
    if rule.frequency == .weekly && !weekdays.isEmpty {
      out.days = weekdays.map { $0.dayOfTheWeek.rawValue }.sorted()
    }
    return out
  }

  private static func dayKey(_ y: Int?, _ m: Int?, _ d: Int?) -> String? {
    guard let y = y, let m = m, let d = d else { return nil }
    return String(format: "%04d-%02d-%02d", y, m, d)
  }
}

@_cdecl("init_plugin_apple_reminders")
public func initPlugin() -> Plugin {
  return RemindersPlugin()
}
