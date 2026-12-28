import CoreLocation
import MapKit
import SwiftRs
import Tauri
import UIKit
import UserNotifications
import WebKit

struct FoundPlace: Encodable {
  let name: String
  var address: String?
  let lat: Double
  let lng: Double
}

struct SearchResponse: Encodable { let places: [FoundPlace] }

struct StatusResponse: Encodable {
  /// "granted", "denied" or "prompt" (not asked yet)
  let location: String
  /// Off when only an approximate location is shared: arrive and leave alerts need the exact one.
  let precise: Bool
}

struct EtaResponse: Encodable { let minutes: Double }
struct WatchResponse: Encodable { let watching: Int }

struct SearchArgs: Decodable { let query: String }

struct Spot: Decodable {
  let lat: Double
  let lng: Double
  var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: lat, longitude: lng) }
}

struct EtaArgs: Decodable {
  /// Missing: where the device is.
  var from: Spot?
  var to: Spot?
  /// "drive", "walk" or "transit"
  let mode: String
  /// Milliseconds since 1970; at most one of them.
  var arrive: Double?
  var depart: Double?
}

struct Alert: Decodable {
  let title: String
  let body: String
  let lat: Double
  let lng: Double
  /// Metres.
  let radius: Double
  /// "arrive" or "leave"
  let on: String

  /// Everything about it: one that hasn't changed is left alone, so it can't miss a crossing.
  var id: String { "\(PlacesPlugin.prefix)\(on):\(lat),\(lng):\(radius):\(title):\(body)" }
}

struct WatchArgs: Decodable { let alerts: [Alert] }

class PlacesPlugin: Plugin, CLLocationManagerDelegate {
  static let prefix = "place:"
  /// iOS watches at most 20 places for an app.
  static let most = 20

  // only touched on the main thread
  private lazy var gps: CLLocationManager = {
    let m = CLLocationManager()
    m.delegate = self
    m.desiredAccuracy = kCLLocationAccuracyHundredMeters
    return m
  }()
  private var asking: [() -> Void] = []
  private var locating: [(Result<CLLocation, Error>) -> Void] = []

  // MARK: permission

  private var allowed: Bool {
    gps.authorizationStatus == .authorizedWhenInUse || gps.authorizationStatus == .authorizedAlways
  }

  private func currentStatus() -> StatusResponse {
    let location: String
    switch gps.authorizationStatus {
    case .authorizedWhenInUse, .authorizedAlways: location = "granted"
    case .notDetermined: location = "prompt"
    default: location = "denied"
    }
    return StatusResponse(location: location, precise: gps.accuracyAuthorization == .fullAccuracy)
  }

  private func ask(_ then: @escaping () -> Void) {
    guard gps.authorizationStatus == .notDetermined else { return then() }
    asking.append(then)
    gps.requestWhenInUseAuthorization()
  }

  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    // also called once when the manager is made, before anyone has answered
    guard manager.authorizationStatus != .notDetermined else { return }
    let waiting = asking
    asking = []
    waiting.forEach { $0() }
  }

  @objc public func status(_ invoke: Invoke) {
    DispatchQueue.main.async { invoke.resolve(self.currentStatus()) }
  }

  /// Asks for the location the first time.
  @objc public func allow(_ invoke: Invoke) {
    DispatchQueue.main.async { self.ask { invoke.resolve(self.currentStatus()) } }
  }

  // MARK: where the device is

  private func locate(_ then: @escaping (Result<CLLocation, Error>) -> Void) {
    ask {
      guard self.allowed else {
        return then(.failure(Self.problem("Hourbento isn't allowed to use your location. Allow it in Settings → Apps → Hourbento → Location.")))
      }
      if let known = self.gps.location, known.timestamp.timeIntervalSinceNow > -120 { return then(.success(known)) }
      self.locating.append(then)
      if self.locating.count == 1 { self.gps.requestLocation() }
    }
  }

  private func located(_ result: Result<CLLocation, Error>) {
    let waiting = locating
    locating = []
    waiting.forEach { $0(result) }
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    if let last = locations.last { located(.success(last)) }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    located(.failure(Self.problem("Couldn't find where you are.")))
  }

  @objc public func here(_ invoke: Invoke) {
    DispatchQueue.main.async {
      self.locate { result in
        switch result {
        case .failure(let error): invoke.reject(error.localizedDescription)
        case .success(let at):
          CLGeocoder().reverseGeocodeLocation(at) { marks, _ in
            let mark = marks?.first
            let address = mark.map { MKPlacemark(placemark: $0).title } ?? nil
            invoke.resolve(FoundPlace(
              name: mark?.name ?? "Dropped pin", address: address,
              lat: at.coordinate.latitude, lng: at.coordinate.longitude))
          }
        }
      }
    }
  }

  // MARK: search

  @objc public func search(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SearchArgs.self)
    DispatchQueue.main.async {
      let request = MKLocalSearch.Request()
      request.naturalLanguageQuery = args.query
      // nearby ones first, if the location is already shared; searching never asks for it
      if self.allowed, let at = self.gps.location {
        request.region = MKCoordinateRegion(center: at.coordinate, latitudinalMeters: 30_000, longitudinalMeters: 30_000)
      }
      MKLocalSearch(request: request).start { response, error in
        if let error = error as? MKError, error.code == .placemarkNotFound {
          return invoke.resolve(SearchResponse(places: []))
        }
        guard let response = response else {
          return invoke.reject(error?.localizedDescription ?? "The search failed.")
        }
        invoke.resolve(SearchResponse(places: response.mapItems.prefix(6).map { item in
          let at = item.placemark.coordinate
          return FoundPlace(
            name: item.name ?? item.placemark.title ?? args.query, address: item.placemark.title,
            lat: at.latitude, lng: at.longitude)
        }))
      }
    }
  }

  // MARK: travel time

  @objc public func eta(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(EtaArgs.self)
    let go: (CLLocationCoordinate2D?) -> Void = { here in
      guard let from = args.from?.coordinate ?? here, let to = args.to?.coordinate ?? here else {
        return invoke.reject("Couldn't find where you are.")
      }
      let request = MKDirections.Request()
      request.source = MKMapItem(placemark: MKPlacemark(coordinate: from))
      request.destination = MKMapItem(placemark: MKPlacemark(coordinate: to))
      switch args.mode {
      case "walk": request.transportType = .walking
      case "transit": request.transportType = .transit
      default: request.transportType = .automobile
      }
      if let t = args.arrive { request.arrivalDate = Date(timeIntervalSince1970: t / 1000) }
      if let t = args.depart { request.departureDate = Date(timeIntervalSince1970: t / 1000) }
      MKDirections(request: request).calculateETA { response, error in
        guard let response = response else {
          let none = (error as? MKError)?.code == .directionsNotFound
          return invoke.reject(none ? "Apple Maps has no way to get there like that." : error?.localizedDescription ?? "No travel time found.")
        }
        invoke.resolve(EtaResponse(minutes: response.expectedTravelTime / 60))
      }
    }
    DispatchQueue.main.async {
      if args.from != nil && args.to != nil { return go(nil) }
      self.locate { result in
        switch result {
        case .failure(let error): invoke.reject(error.localizedDescription)
        case .success(let at): go(at.coordinate)
        }
      }
    }
  }

  // MARK: arrive and leave alerts

  /// Makes the alerts waiting with the system exactly these (the nearest ones, if there are too many).
  @objc public func watch(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(WatchArgs.self)
    DispatchQueue.main.async {
      var alerts = self.allowed ? args.alerts : []
      if alerts.count > Self.most, let at = self.gps.location {
        let far = { (a: Alert) in at.distance(from: CLLocation(latitude: a.lat, longitude: a.lng)) }
        alerts.sort { far($0) < far($1) }
      }
      alerts = Array(alerts.prefix(Self.most))
      let furthest = self.gps.maximumRegionMonitoringDistance

      let center = UNUserNotificationCenter.current()
      center.getPendingNotificationRequests { pending in
        let before = Set(pending.map { $0.identifier }.filter { $0.hasPrefix(Self.prefix) })
        let wanted = Set(alerts.map { $0.id })
        center.removePendingNotificationRequests(withIdentifiers: Array(before.subtracting(wanted)))

        let group = DispatchGroup()
        let lock = NSLock()
        var failed: Error?
        for alert in alerts where !before.contains(alert.id) {
          let radius = furthest > 0 ? min(alert.radius, furthest) : alert.radius
          let region = CLCircularRegion(
            center: CLLocationCoordinate2D(latitude: alert.lat, longitude: alert.lng), radius: radius, identifier: alert.id)
          region.notifyOnEntry = alert.on == "arrive"
          region.notifyOnExit = alert.on == "leave"
          let content = UNMutableNotificationContent()
          content.title = alert.title
          content.body = alert.body
          content.sound = .default
          // every time, until the task is ticked off
          let trigger = UNLocationNotificationTrigger(region: region, repeats: true)
          group.enter()
          center.add(UNNotificationRequest(identifier: alert.id, content: content, trigger: trigger)) { error in
            if let error = error { lock.lock(); failed = error; lock.unlock() }
            group.leave()
          }
        }
        group.notify(queue: .main) {
          if let failed = failed { return invoke.reject(failed.localizedDescription) }
          invoke.resolve(WatchResponse(watching: alerts.count))
        }
      }
    }
  }

  private static func problem(_ text: String) -> NSError {
    NSError(domain: "places", code: 1, userInfo: [NSLocalizedDescriptionKey: text])
  }
}

@_cdecl("init_plugin_places")
public func initPlugin() -> Plugin {
  return PlacesPlugin()
}
