# JEE JARVIS — iOS Companion Integration (Honest Platform Boundaries)

This module provides **supported iOS companion entry points** using official Apple APIs:
- `JeeJarvisAppIntents.swift`: **App Intents** and **Siri Shortcuts** (`Ask JEE JARVIS`, `Resume Project`) calling `/api/universal-command`.
- `JeeJarvisWidget.swift`: **WidgetKit** Home Screen and Lock Screen quick launcher.

### Explicit iOS Platform Limitations
- Apple iOS **does not permit third-party apps to replace Siri** as the system-wide default assistant.
- Apple iOS **does not permit third-party apps to draw a persistent floating orb/overlay** on top of other apps.
- Screen capture on iOS must use explicit ReplayKit / Share Sheet actions initiated by the user.
- Building an `.ipa` requires Xcode on macOS with an Apple Developer signing profile; this repository contains the ready-to-import Swift sources.
