@echo off
REM ============================================================
REM 一键启动后端（Windows）
REM 说明：本机 Rust 为 GNU 工具链，需要 MinGW 的链接器在 PATH 上，
REM      且 rustup 安装时未修改全局 PATH，所以这里临时补齐。
REM 如果 MinGW 在别处，改下面第一行的路径即可。
REM ============================================================
set "MINGW=C:\Users\Lenovo\.workbuddy\binaries\mingw\mingw64\bin"
set "PATH=%MINGW%;%USERPROFILE%\.cargo\bin;%PATH%"
set "CC=gcc"
set "AR=ar"
cd /d "%~dp0"
cargo run
