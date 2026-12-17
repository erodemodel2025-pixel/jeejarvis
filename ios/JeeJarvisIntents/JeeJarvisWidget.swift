import SwiftUI
import WidgetKit

struct JeeJarvisEntry: TimelineEntry {
    let date: Date
}

struct JeeJarvisProvider: TimelineProvider {
    func placeholder(in context: Context) -> JeeJarvisEntry { JeeJarvisEntry(date: Date()) }
    func getSnapshot(in context: Context, completion: @escaping (JeeJarvisEntry) -> Void) {
        completion(JeeJarvisEntry(date: Date()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<JeeJarvisEntry>) -> Void) {
        completion(Timeline(entries: [JeeJarvisEntry(date: Date())], policy: .never))
    }
}

struct JeeJarvisWidgetView: View {
    var entry: JeeJarvisEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(systemName: "sparkles")
                    .foregroundColor(.cyan)
                Text("JEE JARVIS")
                    .font(.headline)
            }
            Text("Tap to launch Universal Command, Mission Control, or Project Continuity.")
                .font(.caption2)
                .foregroundColor(.secondary)
        }
        .padding()
        .widgetURL(URL(string: "https://jeejarvis.edgms.workers.dev/")!)
    }
}

struct JeeJarvisQuickWidget: Widget {
    let kind = "JeeJarvisQuickWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: JeeJarvisProvider()) { entry in
            JeeJarvisWidgetView(entry: entry)
        }
        .configurationDisplayName("JEE JARVIS Quick Launch")
        .description("Launch Universal Command, Voice Mode, or active Projects.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular])
    }
}
