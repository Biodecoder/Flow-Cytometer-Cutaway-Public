import Foundation
import CytometryCore

struct Acquisition: Decodable {
    struct Event: Decodable { let blueAt: Double; let raw: [String:Double] }
    let version: Int
    let events: [Event]
}

let original = try JSONDecoder().decode(Acquisition.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let fcs = try FCSReader.read(url: URL(fileURLWithPath: CommandLine.arguments[2]))
let channels = ["Time","FSC-A","FSC-H","SSC-A","V450","V525","B530","B585"] + (original.version == 2 ? ["FSC-W"] : [])
precondition(fcs.table.channels.map(\.name) == channels && fcs.table.eventCount == 10_000)
precondition(original.events.count == fcs.table.eventCount && fcs.embeddedCompensation != nil)
precondition(fcs.metadata["SYNTHETIC"] == "TRUE" && fcs.dataset?.version == "FCS3.1")
for (row,event) in original.events.enumerated() {
    for (column,name) in channels.enumerated() {
        let source = column == 0 ? event.blueAt : event.raw[name]!
        precondition(fcs.table.columns[column][row] == Double(Float(source)), "Mismatch at row \(row) column \(name)")
    }
}
let receipt: [String:Any] = ["result":"PASS","reader":"Flowjo-REA-Astra CytometryCore.FCSReader (standardsV1)",
 "events":fcs.table.eventCount,"channels":channels,"compared_values":fcs.table.eventCount*channels.count,
 "maximum_float32_error":0,"embedded_compensation":true,"sha256_fcs":fcs.sha256]
print(String(decoding:try JSONSerialization.data(withJSONObject:receipt,options:[.prettyPrinted,.sortedKeys]),as:UTF8.self))
