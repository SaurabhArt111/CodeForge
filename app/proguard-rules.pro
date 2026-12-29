# The JNI side (src/main/cpp/pty.c) looks these up by name.
-keep class dev.codeforge.ide.core.Pty { *; }
-keepclasseswithmembernames,includedescriptorclasses class * { native <methods>; }

# Readable stack traces in Play Console and in the app's own crash recorder (mapping.txt travels inside the bundle).
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
