@echo off
set /p ver="Release number (without v): "
npm run changelog -- --release-tag HEAD --release-name "%ver%"
