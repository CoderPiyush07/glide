; Glide Windows installer (v0.16) — per-user, no admin.
; Compiled with native Linux makensis (installer/build-installer.sh);
; electron-builder's NSIS path needs Wine to build the uninstaller,
; which does not run in our build VM, so the script is hand-written
; and fully inspectable. Unsigned: SmartScreen will warn
; (More info -> Run anyway) until a code-signing certificate exists.
Unicode True
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"

!ifndef VERSION
  !define VERSION "0.16.3"
!endif
!define APPNAME "Glide"
!define PUBLISHER "Piyush"
!define APPDIR "..\dist\Glide-win32-x64"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Glide"

Name "${APPNAME} ${VERSION}"
OutFile "..\release\Glide-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\Glide"
InstallDirRegKey HKCU "${UNINSTKEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "Glide — screen recorder for Windows"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Glide"
VIAddVersionKey "FileDescription" "Glide Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 ${PUBLISHER}"

!define MUI_ICON "..\logo\glide.ico"
!define MUI_UNICON "..\logo\glide.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Glide.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Glide"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
UninstPage custom un.OptionsPageCreate un.OptionsPageLeave
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ; Auto-update launches us with /UPDATE and then quits Glide itself:
  ; wait briefly for it to exit instead of prompting to kill it.
  ; Settings/models (userData) and projects/exports (Videos) live
  ; outside $INSTDIR and are never touched by an update install.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE" $1
  ${IfNot} ${Errors}
    StrCpy $2 0
    updateWait:
      nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq Glide.exe" /NH | find /I "Glide.exe"'
      Pop $0
      ${If} $0 != 0
        Goto updateReady
      ${EndIf}
      IntOp $2 $2 + 1
      ${If} $2 >= 20
        Goto updateReady ; ~10s: fall through, file copy will report any lock
      ${EndIf}
      Sleep 500
      Goto updateWait
    updateReady:
    Return
  ${EndIf}
  ; If Glide is running, ask before closing it (upgrade over a live copy
  ; would fail to overwrite Glide.exe).
  nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq Glide.exe" /NH | find /I "Glide.exe"'
  Pop $0
  ${If} $0 == 0
    MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION \
      "Glide is currently running and will be closed to continue installation." \
      IDOK closeGlide
    Abort
    closeGlide:
    nsExec::Exec 'taskkill /IM Glide.exe /F'
    Sleep 800
  ${EndIf}
FunctionEnd

Section "Glide (required)" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  File /r "${APPDIR}\*.*"
  ; Project file icon lives beside the app so Explorer can find it.
  SetOutPath "$INSTDIR\resources"
  File "..\logo\glide-file.ico"

  ; ---- .glide file association (per-user, HKCU) ----
  WriteRegStr HKCU "Software\Classes\.glide" "" "Glide.Project"
  WriteRegStr HKCU "Software\Classes\.glide\OpenWithProgids" "Glide.Project" ""
  WriteRegStr HKCU "Software\Classes\Glide.Project" "" "Glide Project"
  WriteRegStr HKCU "Software\Classes\Glide.Project" "FriendlyTypeName" "Glide Project"
  WriteRegStr HKCU "Software\Classes\Glide.Project\DefaultIcon" "" "$INSTDIR\resources\glide-file.ico"
  WriteRegStr HKCU "Software\Classes\Glide.Project\shell" "" "open"
  WriteRegStr HKCU "Software\Classes\Glide.Project\shell\open" "FriendlyAppName" "Glide"
  WriteRegStr HKCU "Software\Classes\Glide.Project\shell\open\command" "" '"$INSTDIR\Glide.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\Glide.exe" "FriendlyAppName" "Glide"
  WriteRegStr HKCU "Software\Classes\Applications\Glide.exe\SupportedTypes" ".glide" ""
  WriteRegStr HKCU "Software\Classes\Applications\Glide.exe\shell\open\command" "" '"$INSTDIR\Glide.exe" "%1"'
  ; Registered application + capabilities (Default Apps listing)
  WriteRegStr HKCU "Software\RegisteredApplications" "Glide" "Software\Glide\Capabilities"
  WriteRegStr HKCU "Software\Glide\Capabilities" "ApplicationName" "Glide"
  WriteRegStr HKCU "Software\Glide\Capabilities" "ApplicationDescription" "Screen Studio-style screen recorder for Windows"
  WriteRegStr HKCU "Software\Glide\Capabilities" "ApplicationIcon" "$INSTDIR\Glide.exe,0"
  WriteRegStr HKCU "Software\Glide\Capabilities\FileAssociations" ".glide" "Glide.Project"

  ; Install marker beside Glide.exe: auto-update uses it to tell an
  ; installed copy (self-updates via this installer) from the portable
  ; zip, which never contains it. Removed with $INSTDIR on uninstall.
  FileOpen $0 "$INSTDIR\.glide-installed" w
  FileWrite $0 "${VERSION}$\r$\n"
  FileClose $0
  WriteRegStr HKCU "Software\Glide" "InstalledVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Glide" "InstallLocation" "$INSTDIR"

  ; ---- uninstall registration ----
  WriteUninstaller "$INSTDIR\Uninstall Glide.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "Glide"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\Glide.exe"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Uninstall Glide.exe"'
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  ; EstimatedSize in KB, filled from the packaged folder at build time.
  !ifdef ESTIMATED_KB
    WriteRegDWORD HKCU "${UNINSTKEY}" "EstimatedSize" ${ESTIMATED_KB}
  !endif

  ; Tell Explorer the association changed so icons refresh immediately.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
SectionEnd

Section "Start Menu shortcut" SecStartMenu
  CreateDirectory "$SMPROGRAMS\Glide"
  CreateShortcut "$SMPROGRAMS\Glide\Glide.lnk" "$INSTDIR\Glide.exe" "" "$INSTDIR\Glide.exe" 0
  CreateShortcut "$SMPROGRAMS\Glide\Uninstall Glide.lnk" "$INSTDIR\Uninstall Glide.exe"
SectionEnd

Section "Desktop shortcut" SecDesktop
  CreateShortcut "$DESKTOP\Glide.lnk" "$INSTDIR\Glide.exe" "" "$INSTDIR\Glide.exe" 0
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "Glide app, .glide project file icon + double-click opening, and uninstaller."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecStartMenu} "Add Glide to the Start Menu."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "Put a Glide shortcut on the Desktop."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ---- uninstall data options (v0.16.3) ----
; Downloaded Whisper models + app data/cache are deleted BY DEFAULT
; (Piyush: deleting the app must not leave gigabytes of models behind).
; Projects/exports in Videos are kept unless explicitly ticked.
; Silent uninstall (/S) uses the same defaults. Flags:
;   /KEEPMODELS      keep downloaded models + app data
;   /DELETEPROJECTS  also delete Videos\Glide Projects + Glide Exports
Var UnDeleteModels
Var UnDeleteProjects
Var UnModelsCheck
Var UnProjectsCheck

Function un.onInit
  StrCpy $UnDeleteModels 1
  StrCpy $UnDeleteProjects 0
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/KEEPMODELS" $1
  ${IfNot} ${Errors}
    StrCpy $UnDeleteModels 0
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/DELETEPROJECTS" $1
  ${IfNot} ${Errors}
    StrCpy $UnDeleteProjects 1
  ${EndIf}
FunctionEnd

Function un.OptionsPageCreate
  ${If} ${Silent}
    Abort ; silent: defaults/flags already set in un.onInit
  ${EndIf}
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 28u "Choose what else to remove. Your projects and exports in the Videos folder are kept unless you tick the second box."
  Pop $0
  ${NSD_CreateCheckbox} 0 34u 100% 24u "Delete downloaded caption models and app data/cache (recommended — models can be several GB)"
  Pop $UnModelsCheck
  ${If} $UnDeleteModels == 1
    ${NSD_Check} $UnModelsCheck
  ${EndIf}
  ${NSD_CreateCheckbox} 0 64u 100% 24u "Also delete my Glide Projects and Glide Exports folders in Videos"
  Pop $UnProjectsCheck
  ${If} $UnDeleteProjects == 1
    ${NSD_Check} $UnProjectsCheck
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function un.OptionsPageLeave
  ${NSD_GetState} $UnModelsCheck $UnDeleteModels
  ${NSD_GetState} $UnProjectsCheck $UnDeleteProjects
FunctionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM Glide.exe /F'
  Sleep 500
  RMDir /r "$INSTDIR"
  Delete "$SMPROGRAMS\Glide\Glide.lnk"
  Delete "$SMPROGRAMS\Glide\Uninstall Glide.lnk"
  RMDir "$SMPROGRAMS\Glide"
  Delete "$DESKTOP\Glide.lnk"
  ; Association: only clear the .glide default if it still points at us.
  ReadRegStr $0 HKCU "Software\Classes\.glide" ""
  ${If} $0 == "Glide.Project"
    DeleteRegKey HKCU "Software\Classes\.glide"
  ${Else}
    DeleteRegValue HKCU "Software\Classes\.glide\OpenWithProgids" "Glide.Project"
  ${EndIf}
  DeleteRegKey HKCU "Software\Classes\Glide.Project"
  DeleteRegKey HKCU "Software\Classes\Applications\Glide.exe"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Glide"
  DeleteRegKey HKCU "Software\Glide"
  DeleteRegKey HKCU "${UNINSTKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ; Models + app data/cache: deleted by default (checkbox / silent
  ; default), kept only with the box unticked or /KEEPMODELS.
  ; Electron userData is %APPDATA%\glide (models under ...\models);
  ; Chromium cache may also sit under %LOCALAPPDATA%\glide.
  ${If} $UnDeleteModels == 1
    RMDir /r "$APPDATA\glide"
    RMDir /r "$LOCALAPPDATA\glide"
  ${EndIf}
  ; Projects/exports: only on explicit checkbox or /DELETEPROJECTS.
  ${If} $UnDeleteProjects == 1
    RMDir /r "$VIDEOS\Glide Projects"
    RMDir /r "$VIDEOS\Glide Exports"
  ${EndIf}
SectionEnd
