#!/bin/sh
# Creates the upload key for Google Play, once, in ~/codeforge-keys. usage: tools/release/make-keystore.sh [folder]
D="$(cd "$(dirname "$0")" && pwd)"; J="${JAVA_HOME:+$JAVA_HOME/bin/}java"
[ -z "$JAVA_HOME" ] && [ -x "/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java" ] && J="/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin/java"
exec "$J" "$D/MakeKeystore.java" "$@"
