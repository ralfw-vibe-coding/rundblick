// rb-kalender – EventKit-Helfer für Rundblick.
// Spricht JSON-Zeilen über stdin/stdout:
//   → {"id":1,"op":"zugriff"}                       ← {"id":1,"ok":true,"daten":"erlaubt"}
//   → {"id":2,"op":"kalender"}                      ← {"id":2,"ok":true,"daten":[{id,name,konto,farbe}]}
//   → {"id":3,"op":"termine","von":"2026-11-01","bis":"2026-11-30"}
//   → {"id":4,"op":"anlegen","kalenderId":"…","titel":"…","notiz":"…","datum":"2026-11-19","start":"10:00","dauer":60}  ← Termin (mit uid)
//   → {"id":5,"op":"aendern","uid":"…", titel, notiz, datum, start, dauer}   ← Termin oder null (nicht gefunden)
//   → {"id":6,"op":"loeschen","uid":"…"}                                       ← true/false
//   → {"id":7,"op":"lesen","uid":"…"}                                          ← Termin oder null
//   → {"id":8,"op":"entfernen","termin":"<id aus termine>","uid":"…","tag":"…","beginn":"10:00"|null}                     ← true/false (nur dieses Vorkommen, auch in Serien)
//   → {"id":9,"op":"verschieben","termin":"<id>","datum":"…","start":"10:00","dauer":60}  ← Termin oder null (nur dieses Vorkommen)
//   ← {"ereignis":"geaendert"}   (wenn macOS Kalenderänderungen meldet)
// Termine tragen „uid“ (Kennung beim Anbieter, geräteübergreifend gleich), „notiz“ und „geaendert“ (ISO-Zeit).
import EventKit
import Foundation
import CoreGraphics

let store = EKEventStore()
let ausgabe = FileHandle.standardOutput
let sperre = NSLock()

func sende(_ obj: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: obj, options: []) else { return }
  sperre.lock(); defer { sperre.unlock() }
  ausgabe.write(data)
  ausgabe.write("\n".data(using: .utf8)!)
}

func status() -> String {
  let s = EKEventStore.authorizationStatus(for: .event)
  switch s {
  case .fullAccess: return "erlaubt"
  case .notDetermined: return "unbestimmt"
  case .denied, .restricted, .writeOnly: return "verweigert"
  @unknown default:
    return s.rawValue == 3 ? "erlaubt" : "verweigert"
  }
}

let tagFormat: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"; return f }()
let zeitFormat: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "HH:mm"; return f }()

let isoFormat: ISO8601DateFormatter = ISO8601DateFormatter()

/** Kennung des Eintrags beim Anbieter (iCloud/Google) – geräteübergreifend gleich; Ersatz: lokale Kennung.
 *  Alle Vorkommen einer Serie teilen sie (einzeln geänderte tragen teils den Zusatz „/RID=…“, der hier wegfällt). */
func basisUid(_ e: EKEvent) -> String {
  let u = e.calendarItemExternalIdentifier ?? e.calendarItemIdentifier
  if let r = u.range(of: "/RID=") { return String(u[..<r.lowerBound]) }
  return u
}
let VORKOMMEN = "#vorkommen="
/** Kennung genau dieses Termins: bei Serien ergänzt um den ursprünglichen Beginn des Vorkommens – der bleibt,
 *  auch wenn das Vorkommen verschoben wird. So trifft eine Verknüpfung nie einen anderen Termin der Serie. */
func uid(_ e: EKEvent) -> String {
  guard e.hasRecurrenceRules || e.isDetached, let o = e.occurrenceDate else { return e.calendarItemExternalIdentifier ?? e.calendarItemIdentifier }
  return "\(basisUid(e))\(VORKOMMEN)\(Int(o.timeIntervalSince1970))"
}

func finde(_ u: String) -> EKEvent? {
  if let r = u.range(of: VORKOMMEN), let sek = Double(u[r.upperBound...]) {
    let basis = String(u[..<r.lowerBound]), o = Date(timeIntervalSince1970: sek)
    let passt = { (e: EKEvent) in uid(e) == u }
    // meist liegt das Vorkommen noch an seinem Tag, sonst wurde es verschoben: bis zu einem Jahr darum herum suchen
    for tage in [2.0, 370.0] {
      let p = store.predicateForEvents(withStart: o.addingTimeInterval(-tage * 86400), end: o.addingTimeInterval(tage * 86400), calendars: nil)
      if let e = store.events(matching: p).first(where: passt) { return e }
    }
    return store.calendarItems(withExternalIdentifier: basis).compactMap({ $0 as? EKEvent }).first(where: { $0.isDetached && passt($0) })
  }
  if let e = store.calendarItems(withExternalIdentifier: u).compactMap({ $0 as? EKEvent }).first { return e }
  return store.calendarItem(withIdentifier: u) as? EKEvent
}

/** Vorkommen finden: zuerst per Termin-Kennung dieses Geräts (<calendarItemIdentifier>@<Beginn in Sekunden>[#Tag]),
 *  sonst per UID + Tag + Beginn (Kennung stammt von einem anderen Gerät, z. B. Auftrag vom Phone) */
func vorkommen(_ a: [String: Any]) -> EKEvent? {
  if let roh = (a["termin"] as? String)?.split(separator: "#").first, let at = roh.lastIndex(of: "@"), let sek = Double(roh[roh.index(after: at)...]) {
    let kennung = String(roh[..<at]), beginn = Date(timeIntervalSince1970: sek)
    let p = store.predicateForEvents(withStart: beginn.addingTimeInterval(-86400), end: beginn.addingTimeInterval(86400), calendars: nil)
    if let e = store.events(matching: p).first(where: { $0.calendarItemIdentifier == kennung && Int($0.startDate.timeIntervalSince1970) == Int(sek) }) { return e }
  }
  guard let u = a["uid"] as? String, let tag = a["tag"] as? String, let t0 = tagFormat.date(from: tag),
        let t1 = Calendar.current.date(byAdding: .day, value: 1, to: t0) else { return nil }
  let beginn = a["beginn"] as? String
  let p = store.predicateForEvents(withStart: t0, end: t1, calendars: nil)
  return store.events(matching: p).first(where: { e in
    guard uid(e) == u || basisUid(e) == u, let s = e.startDate else { return false }
    return beginn == nil ? e.isAllDay : (!e.isAllDay && tagFormat.string(from: s) == tag && zeitFormat.string(from: s) == beginn)
  })
}

/** Anzahl der Tage eines ganztägigen Termins */
func ganzeTage(_ e: EKEvent) -> Int {
  guard let s = e.startDate, let en = e.endDate else { return 1 }
  var n = 0, t = Calendar.current.startOfDay(for: s)
  while t < en && n < 1000 { n += 1; t = Calendar.current.date(byAdding: .day, value: 1, to: t)! }
  return max(1, n)
}

func eintrag(_ e: EKEvent) -> [String: Any] {
  let s = e.startDate ?? Date(), en = e.endDate ?? s
  var r: [String: Any] = ["id": "\(e.calendarItemIdentifier)@\(Int(s.timeIntervalSince1970))", "kalenderId": e.calendar.calendarIdentifier, "titel": e.title ?? "",
          "datum": tagFormat.string(from: s), "start": e.isAllDay ? NSNull() : zeitFormat.string(from: s) as Any,
          "dauer": e.isAllDay ? 0 : max(0, Int(en.timeIntervalSince(s) / 60)), "ort": e.location ?? "",
          "uid": uid(e), "notiz": e.notes ?? "", "geaendert": e.lastModifiedDate.map { isoFormat.string(from: $0) } ?? NSNull(), "serie": e.hasRecurrenceRules || e.isDetached]
  if e.isAllDay { r["erster"] = tagFormat.string(from: s); r["tage"] = ganzeTage(e) }
  return r
}

/** Setzt Tag und Zeit. start = nil: ganztägig über „tage“ Tage. Fehlt dauer bzw. tage, bleibt die bisherige Länge. */
func setzeZeit(_ e: EKEvent, datum: String, start: String?, dauer: Int?, tage: Int?) -> Bool {
  guard let tag = tagFormat.date(from: datum) else { return false }
  if let start = start {
    let teile = start.split(separator: ":").compactMap { Int($0) }
    guard teile.count == 2, let beginn = Calendar.current.date(bySettingHour: teile[0], minute: teile[1], second: 0, of: tag) else { return false }
    var laenge = 3600.0
    if let d = dauer { laenge = Double(d) * 60 } else if !e.isAllDay, let s = e.startDate, let en = e.endDate { laenge = en.timeIntervalSince(s) }
    e.isAllDay = false
    e.startDate = beginn
    e.endDate = beginn.addingTimeInterval(laenge)
  } else {
    let n = tage ?? (e.isAllDay ? ganzeTage(e) : 1)
    let beginn = Calendar.current.startOfDay(for: tag)
    guard n > 0, let letzter = Calendar.current.date(byAdding: .day, value: n - 1, to: beginn),
          let ende = Calendar.current.date(bySettingHour: 23, minute: 59, second: 59, of: letzter) else { return false }
    e.isAllDay = true
    e.startDate = beginn
    e.endDate = ende
  }
  return true
}

/** Setzt Inhalt und Zeit eines neuen oder gespiegelten Termins (ohne start: ganztägig; ort nur, wenn angegeben) */
func setze(_ e: EKEvent, _ a: [String: Any]) -> Bool {
  guard let datum = a["datum"] as? String else { return false }
  e.title = a["titel"] as? String ?? e.title
  e.notes = a["notiz"] as? String ?? e.notes
  if let ort = a["ort"] as? String { e.location = ort.isEmpty ? nil : ort }
  let start = a["start"] as? String
  return setzeZeit(e, datum: datum, start: start, dauer: (a["dauer"] as? Int) ?? 60, tage: a["tage"] as? Int)
}

func hex(_ c: CGColor?) -> String {
  guard let c = c, let srgb = CGColorSpace(name: CGColorSpace.sRGB),
        let k = c.converted(to: srgb, intent: .defaultIntent, options: nil)?.components, k.count >= 3 else { return "#888888" }
  return String(format: "#%02x%02x%02x", Int(k[0] * 255), Int(k[1] * 255), Int(k[2] * 255))
}

func kalender() -> [[String: Any]] {
  store.calendars(for: .event).map { k in
    ["id": k.calendarIdentifier, "name": k.title, "konto": k.source?.title ?? "", "farbe": hex(k.cgColor), "schreibbar": k.allowsContentModifications]
  }
}

func termine(von: String, bis: String) -> [[String: Any]] {
  guard let start = tagFormat.date(from: von), let endeTag = tagFormat.date(from: bis),
        let ende = Calendar.current.date(byAdding: .day, value: 1, to: endeTag) else { return [] }
  var ergebnis: [[String: Any]] = []
  // EventKit liefert Serien bereits aufgelöst; große Bereiche in Jahresstücken abfragen
  var a = start
  while a < ende {
    let b = min(Calendar.current.date(byAdding: .day, value: 365, to: a)!, ende)
    let p = store.predicateForEvents(withStart: a, end: b, calendars: nil)
    for e in store.events(matching: p) {
      guard let s = e.startDate, let en = e.endDate else { continue }
      if s < a && a != start { continue } // Doppelte an Stückgrenzen vermeiden
      let id = "\(e.calendarItemIdentifier)@\(Int(s.timeIntervalSince1970))"
      if e.isAllDay {
        // ganztägig: ein Eintrag pro Tag
        var t = Calendar.current.startOfDay(for: s)
        var eintragTag = eintrag(e)
        while t < en && t < ende {
          if t >= start {
            eintragTag["id"] = "\(id)#\(tagFormat.string(from: t))"; eintragTag["datum"] = tagFormat.string(from: t)
            ergebnis.append(eintragTag)
          }
          t = Calendar.current.date(byAdding: .day, value: 1, to: t)!
        }
      } else {
        // volle Dauer, auch über Mitternacht – die Anzeige kürzt selbst auf den Tag
        ergebnis.append(eintrag(e))
      }
    }
    a = b
  }
  return ergebnis
}

func bearbeite(_ zeile: String) {
  guard let data = zeile.data(using: .utf8), let anfrage = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let op = anfrage["op"] as? String else { return }
  let id = anfrage["id"] ?? NSNull()
  switch op {
  case "zugriff":
    if status() == "unbestimmt" {
      store.requestFullAccessToEvents { _, _ in
        store.reset()
        sende(["id": id, "ok": true, "daten": status()])
      }
    } else {
      sende(["id": id, "ok": true, "daten": status()])
    }
  case "status":
    sende(["id": id, "ok": true, "daten": status()])
  case "kalender":
    sende(["id": id, "ok": true, "daten": status() == "erlaubt" ? kalender() : []])
  case "termine":
    let von = anfrage["von"] as? String ?? "", bis = anfrage["bis"] as? String ?? ""
    sende(["id": id, "ok": true, "daten": status() == "erlaubt" ? termine(von: von, bis: bis) : []])
  case "anlegen":
    guard status() == "erlaubt", let kid = anfrage["kalenderId"] as? String, let kal = store.calendar(withIdentifier: kid) else {
      sende(["id": id, "ok": false, "fehler": "Kalender nicht gefunden oder kein Zugriff"]); return
    }
    let e = EKEvent(eventStore: store)
    e.calendar = kal
    guard setze(e, anfrage) else { sende(["id": id, "ok": false, "fehler": "Datum/Uhrzeit ungültig"]); return }
    do { try store.save(e, span: .thisEvent, commit: true); sende(["id": id, "ok": true, "daten": eintrag(e)]) }
    catch { sende(["id": id, "ok": false, "fehler": error.localizedDescription]) }
  case "aendern":
    guard let u = anfrage["uid"] as? String, let e = finde(u) else { sende(["id": id, "ok": true, "daten": NSNull()]); return }
    guard setze(e, anfrage) else { sende(["id": id, "ok": false, "fehler": "Datum/Uhrzeit ungültig"]); return }
    do { try store.save(e, span: .thisEvent, commit: true); sende(["id": id, "ok": true, "daten": eintrag(e)]) }
    catch { sende(["id": id, "ok": false, "fehler": error.localizedDescription]) }
  case "loeschen":
    guard let u = anfrage["uid"] as? String, let e = finde(u) else { sende(["id": id, "ok": true, "daten": false]); return }
    do { try store.remove(e, span: .thisEvent, commit: true); sende(["id": id, "ok": true, "daten": true]) }
    catch { sende(["id": id, "ok": false, "fehler": error.localizedDescription]) }
  case "entfernen":
    // genau dieses Vorkommen löschen
    guard let e = vorkommen(anfrage) else { sende(["id": id, "ok": true, "daten": false]); return }
    do { try store.remove(e, span: .thisEvent, commit: true); sende(["id": id, "ok": true, "daten": true]) }
    catch { sende(["id": id, "ok": false, "fehler": error.localizedDescription]) }
  case "bearbeiten":
    // genau dieses Vorkommen ändern – nur die angegebenen Felder (titel, notiz, ort, zeit); alles andere bleibt
    guard let e = vorkommen(anfrage) else { sende(["id": id, "ok": true, "daten": NSNull()]); return }
    let x = anfrage["aenderung"] as? [String: Any] ?? [:]
    if let t = x["titel"] as? String { e.title = t }
    if let n = x["notiz"] as? String { e.notes = n.isEmpty ? nil : n }
    if let o = x["ort"] as? String { e.location = o.isEmpty ? nil : o }
    if let z = x["zeit"] as? [String: Any] {
      guard let datum = z["datum"] as? String, setzeZeit(e, datum: datum, start: z["start"] as? String, dauer: z["dauer"] as? Int, tage: z["tage"] as? Int) else {
        store.reset(); sende(["id": id, "ok": false, "fehler": "Datum/Uhrzeit ungültig"]); return
      }
    }
    do { try store.save(e, span: .thisEvent, commit: true); sende(["id": id, "ok": true, "daten": eintrag(e)]) }
    catch { store.reset(); sende(["id": id, "ok": false, "fehler": error.localizedDescription]) }
  case "lesen":
    guard let u = anfrage["uid"] as? String, let e = finde(u) else { sende(["id": id, "ok": true, "daten": NSNull()]); return }
    sende(["id": id, "ok": true, "daten": eintrag(e)])
  default:
    sende(["id": id, "ok": false, "fehler": "unbekannte Operation \(op)"])
  }
}

NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: store, queue: nil) { _ in
  sende(["ereignis": "geaendert"])
}

DispatchQueue.global().async {
  while let zeile = readLine() { bearbeite(zeile) }
  exit(0)
}
RunLoop.main.run()
