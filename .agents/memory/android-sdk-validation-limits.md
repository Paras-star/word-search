---
name: Android SDK validation limits
description: This workspace currently lacks an Android SDK for Gradle dependency reports and R8 output.
---

This workspace currently has no Android SDK configured (`ANDROID_HOME` and `ANDROID_SDK_ROOT` are unset).

**Why:** Gradle fails during Android project configuration with “SDK location not found” before it can resolve the app dependency graph or produce an R8 mapping.

**How to apply:** Check SDK availability before promising local Android release-build evidence. Maven POMs and installed Gradle declarations can identify versions, but they do not replace a resolved Gradle graph or mapping-file verification.
