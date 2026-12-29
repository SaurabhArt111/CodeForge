@echo off
rem Builds the file for Google Play. Result: release\CodeForge-<version>-play.aab
setlocal
cd /d "%~dp0..\.."
call "%~dp0java-env.bat" || goto fail
if not exist "%USERPROFILE%\codeforge-keys\keystore.properties" if not exist keystore.properties if not defined CF_KEYSTORE_FILE (
  echo There is no upload key yet. Creating one now.
  "%JAVA_HOME%\bin\java.exe" "%~dp0MakeKeystore.java" || goto fail
)
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed, so the checks are skipped.
) else (
  node tools\release\check-play.mjs || goto fail
)
call gradlew.bat :app:releasePlay || goto fail
echo.
echo Done. Upload the .aab file from this folder in Play Console:
echo %CD%\release
start "" "%CD%\release"
goto end
:fail
echo.
echo Stopped. The message above says why.
:end
pause
