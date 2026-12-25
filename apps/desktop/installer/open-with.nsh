; Adds UniNote to the "Open with" list for the files it can read. It never makes itself the usual app for any of
; them: that is the student's choice. Electron-builder's own fileAssociations would take them over.
!macro uninoteType EXT ACTION
  !if "${ACTION}" == "add"
    WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${PRODUCT_FILENAME}.File" ""
  !else
    DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${PRODUCT_FILENAME}.File"
  !endif
!macroend
!macro uninoteTypes ACTION
  !insertmacro uninoteType "pdf" "${ACTION}"
  !insertmacro uninoteType "pptx" "${ACTION}"
  !insertmacro uninoteType "docx" "${ACTION}"
  !insertmacro uninoteType "md" "${ACTION}"
!macroend

!macro customInstall
  WriteRegStr SHCTX "Software\Classes\${PRODUCT_FILENAME}.File" "" "Document"
  WriteRegStr SHCTX "Software\Classes\${PRODUCT_FILENAME}.File\DefaultIcon" "" "$appExe,0"
  WriteRegStr SHCTX "Software\Classes\${PRODUCT_FILENAME}.File\shell\open\command" "" '"$appExe" "%1"'
  !insertmacro uninoteTypes "add"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  !insertmacro uninoteTypes "remove"
  DeleteRegKey SHCTX "Software\Classes\${PRODUCT_FILENAME}.File"
!macroend
