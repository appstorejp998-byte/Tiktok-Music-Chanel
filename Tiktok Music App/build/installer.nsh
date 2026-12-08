!macro customInit
  nsExec::Exec 'taskkill /F /IM "Tiktok Music.exe" /IM "crashpad_handler.exe" /T'
  Pop $0
!macroend
