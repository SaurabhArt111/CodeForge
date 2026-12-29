@echo off
setlocal
call "%~dp0java-env.bat" || goto end
"%JAVA_HOME%\bin\java.exe" "%~dp0MakeKeystore.java" %*
:end
pause
