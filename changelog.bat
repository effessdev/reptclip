@echo off
set /p ver="Release number (without v): "
set GITHUB_REPOSITORY=effessdev/reptclip
npm run changelog -- --release-tag HEAD --release-name "%ver%"
