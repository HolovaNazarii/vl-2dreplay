@echo off
rem Builds dist\VrfViewer.exe: one file that runs without .NET installed.
cd /d "%~dp0"
dotnet publish converter\VrfConvert.csproj -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:DebugType=none -p:PublishDocumentationFiles=false -p:PublishReferencesDocumentationFiles=false -o dist
