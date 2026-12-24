#!/usr/bin/env bash
# Update the generated module and its contract together. A normal web build uses
# the last verified export, so it works without Android Studio or Gradle.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "${PALLINO_CORE_EXPORT:-}" ]]; then
    source_dir="$PALLINO_CORE_EXPORT"
else
    android="${PALLINO_ROOT:-$PWD/../pallino}"
    if [[ ! -f "$android/core/build.gradle.kts" ]]; then
        echo 'Set PALLINO_ROOT to a Pallino checkout with :core or PALLINO_CORE_EXPORT to a completed export.' >&2
        exit 1
    fi
    studio="$HOME/.local/share/JetBrains/Toolbox/apps/android-studio"
    if [[ -z "${JAVA_HOME:-}" && -x "$studio/jbr/bin/java" ]]; then export JAVA_HOME="$studio/jbr"; fi
    (cd "$android" && ./gradlew -q :core:exportAdd)
    source_dir="$android/core/build/web"
fi
files=(dist/add.mjs dist/add.d.mts contracts/add.json LICENSE)
for file in "${files[@]}"; do
    [[ -s "$source_dir/$file" ]] || { echo "Missing export: $source_dir/$file" >&2; exit 1; }
done
mkdir -p core/dist core/contracts
for file in "${files[@]}"; do cp "$source_dir/$file" "core/$file"; done
