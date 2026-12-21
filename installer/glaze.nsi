; Glaze — installateur Windows (NSIS)
Unicode true
ManifestDPIAware true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

!ifndef VERSION
  !define VERSION "0.3.0"
!endif
!define APP "Glaze"
!define EXE "Glaze.exe"
!define PUBLISHER "Jordan Portilla"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"

Name "${APP}"
OutFile "out\Glaze-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
BrandingText "${APP} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "Installateur de ${APP}"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "© 2026 ${PUBLISHER}"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Bienvenue dans Glaze"
!define MUI_WELCOMEPAGE_TEXT "Le navigateur rapide et glassy.$\r$\n$\r$\nCet assistant va installer Glaze ${VERSION} sur ton PC, avec un raccourci sur le Bureau et dans le menu Démarrer.$\r$\n$\r$\nClique sur Suivant pour continuer."
!define MUI_FINISHPAGE_TITLE "Glaze est installé !"
!define MUI_FINISHPAGE_TEXT "Tu peux le lancer maintenant. Pour en faire ton navigateur par défaut : Paramètres de Glaze › Navigateur par défaut."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Lancer Glaze"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

Var IsUpdate

Var RunHidden
Function .onInit
  StrCpy $IsUpdate "0"
  StrCpy $RunHidden "0"
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--run" $R1
  ${IfNot} ${Errors}
    StrCpy $IsUpdate "1"
  ${EndIf}
  ClearErrors
  ${GetOptions} $R0 "--hidden" $R1
  ${IfNot} ${Errors}
    StrCpy $RunHidden "1"
  ${EndIf}
FunctionEnd

Section "Glaze" SecMain
  SectionIn RO
  ; ferme Glaze s'il tourne encore (mise à jour)
  nsExec::Exec 'taskkill /IM ${EXE} /T'
  Sleep 1500
  nsExec::Exec 'taskkill /F /IM ${EXE} /T'
  Sleep 500

  ; ---- ancien nom : retire proprement l'ancienne installation (GoyNav) ----
  nsExec::Exec 'taskkill /F /IM GoyNav.exe /T'
  Sleep 400
  RMDir /r "$LOCALAPPDATA\Programs\GoyNav"
  Delete "$DESKTOP\GoyNav.lnk"
  Delete "$SMPROGRAMS\GoyNav.lnk"
  DeleteRegKey HKCU "Software\Classes\GoyNavHTML"
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\GoyNav"
  DeleteRegValue HKCU "Software\RegisteredApplications" "GoyNav"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\GoyNav"
  DeleteRegKey HKCU "Software\GoyNav"
  ; (les données de GoyNav sont récupérées par Glaze au premier lancement)

  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\resources\app"
  File /r "..\build\Glaze\*.*"
  FileOpen $0 "$INSTDIR\installed.flag" w
  FileWrite $0 "${VERSION}"
  FileClose $0
  WriteUninstaller "$INSTDIR\Desinstaller Glaze.exe"

  ; raccourcis
  ${If} ${Silent}
    ${If} ${FileExists} "$DESKTOP\${APP}.lnk"
      CreateShortCut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
    ${EndIf}
  ${Else}
    CreateShortCut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  ${EndIf}
  CreateShortCut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  WriteRegStr HKCU "Software\${APP}" "InstallDir" "$INSTDIR"

  ; ---- enregistrement comme navigateur (pour "navigateur par défaut") ----
  WriteRegStr HKCU "Software\Classes\GlazeHTML" "" "Document Glaze"
  WriteRegStr HKCU "Software\Classes\GlazeHTML" "AppUserModelId" "fr.glaze.browser"
  WriteRegStr HKCU "Software\Classes\GlazeHTML\Application" "AppUserModelId" "fr.glaze.browser"
  WriteRegStr HKCU "Software\Classes\GlazeHTML\Application" "ApplicationName" "${APP}"
  WriteRegStr HKCU "Software\Classes\GlazeHTML\Application" "ApplicationIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\GlazeHTML\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "Software\Classes\GlazeHTML\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'

  !define SMI "Software\Clients\StartMenuInternet\${APP}"
  WriteRegStr HKCU "${SMI}" "" "${APP}"
  WriteRegStr HKCU "${SMI}\DefaultIcon" "" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${SMI}\shell\open\command" "" '"$INSTDIR\${EXE}"'
  WriteRegStr HKCU "${SMI}\Capabilities" "ApplicationName" "${APP}"
  WriteRegStr HKCU "${SMI}\Capabilities" "ApplicationDescription" "Glaze, le navigateur rapide et glassy"
  WriteRegStr HKCU "${SMI}\Capabilities" "ApplicationIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${SMI}\Capabilities\StartMenu" "StartMenuInternet" "${APP}"
  WriteRegStr HKCU "${SMI}\Capabilities\URLAssociations" "http" "GlazeHTML"
  WriteRegStr HKCU "${SMI}\Capabilities\URLAssociations" "https" "GlazeHTML"
  WriteRegStr HKCU "${SMI}\Capabilities\FileAssociations" ".htm" "GlazeHTML"
  WriteRegStr HKCU "${SMI}\Capabilities\FileAssociations" ".html" "GlazeHTML"
  WriteRegStr HKCU "${SMI}\Capabilities\FileAssociations" ".pdf" "GlazeHTML"
  WriteRegStr HKCU "${SMI}\Capabilities\FileAssociations" ".svg" "GlazeHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "${APP}" "${SMI}\Capabilities"

  ; ---- désinstallation (Paramètres Windows › Applications) ----
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Desinstaller Glaze.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Desinstaller Glaze.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  ${If} $IsUpdate == "1"
    ${If} $RunHidden == "1"
      Exec '"$INSTDIR\${EXE}" --hidden'
    ${Else}
      Exec '"$INSTDIR\${EXE}"'
    ${EndIf}
  ${EndIf}
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM ${EXE} /T'
  Sleep 800
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMPROGRAMS\${APP}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Classes\GlazeHTML"
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\${APP}"
  DeleteRegValue HKCU "Software\RegisteredApplications" "${APP}"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\${APP}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ; tes favoris, mots de passe et réglages restent dans %APPDATA%\Glaze
SectionEnd
