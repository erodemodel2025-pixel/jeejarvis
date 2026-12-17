import Foundation
import AppIntents

@available(iOS 16.0, *)
struct AskJeeJarvisIntent: AppIntent {
    static var title: LocalizedStringResource = "Ask JEE JARVIS"
    static var description = IntentDescription("Send a Universal Command to your JEE JARVIS assistant or resume a project.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Command")
    var command: String

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let url = URL(string: "https://jeejarvis.edgms.workers.dev/api/universal-command") else {
            return .result(dialog: "JEE JARVIS endpoint configuration unavailable.")
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let payload: [String: Any] = [
            "command": command,
            "sessionId": "ios_app_intent"
        ]
        req.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, _) = try await URLSession.shared.data(for: req)
        if let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
           let summary = json["summary"] as? String {
            return .result(dialog: IntentDialog(stringLiteral: summary))
        }
        return .result(dialog: "Command processed.")
    }
}

@available(iOS 16.0, *)
struct ResumeProjectIntent: AppIntent {
    static var title: LocalizedStringResource = "Resume JEE JARVIS Project"
    static var description = IntentDescription("Resume your active Project Continuity workspace in JEE JARVIS.")

    @Parameter(title: "Project Name")
    var projectName: String

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let intent = AskJeeJarvisIntent()
        intent.command = "Resume \(projectName)"
        return try await intent.perform()
    }
}

@available(iOS 16.0, *)
struct JeeJarvisShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AskJeeJarvisIntent(),
            phrases: [
                "Ask \(.applicationName)",
                "Run Universal Command in \(.applicationName)"
            ],
            shortTitle: "Ask JEE JARVIS",
            systemImageName: "sparkles"
        )
        AppShortcut(
            intent: ResumeProjectIntent(),
            phrases: [
                "Resume project in \(.applicationName)"
            ],
            shortTitle: "Resume Project",
            systemImageName: "folder.fill"
        )
    }
}
