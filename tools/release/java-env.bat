@echo off
rem Finds a JDK: JAVA_HOME first, then the one that comes with Android Studio.
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" exit /b 0
for %%D in ("%ProgramFiles%\Android\Android Studio\jbr" "%LOCALAPPDATA%\Programs\Android Studio\jbr" "%ProgramFiles%\Android\Android Studio\jre") do if exist "%%~D\bin\java.exe" set "JAVA_HOME=%%~D"
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\java.exe" exit /b 0
echo No Java found. Install Android Studio, or set JAVA_HOME to a JDK 17 or newer.
exit /b 1
