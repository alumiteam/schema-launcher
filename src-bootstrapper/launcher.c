#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shellapi.h>
#include <shlobj.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct {
    uint64_t size;
    uint64_t hash;
    uint64_t writeTime;
} ResourceStamp;

static int GetPathSizeAndWriteTime(const wchar_t* path, uint64_t* outSize, uint64_t* outWriteTime) {
    WIN32_FILE_ATTRIBUTE_DATA fad;
    if (!GetFileAttributesExW(path, GetFileExInfoStandard, &fad)) return 0;
    if (fad.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) return 0;
    *outSize = ((uint64_t)fad.nFileSizeHigh << 32) | (uint64_t)fad.nFileSizeLow;
    *outWriteTime = ((uint64_t)fad.ftLastWriteTime.dwHighDateTime << 32) | (uint64_t)fad.ftLastWriteTime.dwLowDateTime;
    return 1;
}

static int StampMatchesFile(const wchar_t* destPath, const wchar_t* stampPath, DWORD size, uint64_t hash) {
    uint64_t diskSize = 0, diskWriteTime = 0;
    if (!GetPathSizeAndWriteTime(destPath, &diskSize, &diskWriteTime)) return 0;
    if (diskSize != (uint64_t)size) return 0;

    HANDLE hStamp = CreateFileW(stampPath, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                                NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (hStamp == INVALID_HANDLE_VALUE) return 0;
    ResourceStamp stamp = {0, 0, 0};
    DWORD read = 0;
    BOOL ok = ReadFile(hStamp, &stamp, sizeof(stamp), &read, NULL);
    CloseHandle(hStamp);
    return ok && read == sizeof(stamp) &&
           stamp.size == (uint64_t)size &&
           stamp.hash == hash &&
           stamp.writeTime == diskWriteTime;
}

static void WriteStampFile(const wchar_t* destPath, const wchar_t* stampPath, DWORD size, uint64_t hash) {
    uint64_t diskSize = 0, diskWriteTime = 0;
    if (!GetPathSizeAndWriteTime(destPath, &diskSize, &diskWriteTime) || diskSize != (uint64_t)size) return;
    HANDLE hStamp = CreateFileW(stampPath, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (hStamp == INVALID_HANDLE_VALUE) return;
    ResourceStamp stamp = { (uint64_t)size, hash, diskWriteTime };
    DWORD written = 0;
    WriteFile(hStamp, &stamp, sizeof(stamp), &written, NULL);
    CloseHandle(hStamp);
}

static int FileMatchesResource(const wchar_t* path, const void* data, DWORD size) {
    HANDLE file = CreateFileW(path, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE,
                              NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (file == INVALID_HANDLE_VALUE) return 0;
    LARGE_INTEGER length;
    int matches = GetFileSizeEx(file, &length) && length.QuadPart == size;
    BYTE buffer[65536];
    DWORD offset = 0;
    while (matches && offset < size) {
        DWORD count = size - offset;
        if (count > sizeof(buffer)) count = sizeof(buffer);
        DWORD read = 0;
        matches = ReadFile(file, buffer, count, &read, NULL) && read == count &&
                  memcmp(buffer, (const BYTE*)data + offset, count) == 0;
        offset += count;
    }
    CloseHandle(file);
    return matches;
}

static int WriteResourceToFile(int resId, const wchar_t* destPath, uint64_t hash) {
    HRSRC hRes = FindResourceW(NULL, MAKEINTRESOURCEW(resId), (LPCWSTR)10);
    if (!hRes) return 0;
    DWORD size = SizeofResource(NULL, hRes);
    if (size == 0) return 0;

    wchar_t stampPath[MAX_PATH];
    int stampLen = swprintf(stampPath, MAX_PATH, L"%ls.stamp", destPath);
    if (stampLen < 0 || stampLen >= MAX_PATH) return 0;

    if (StampMatchesFile(destPath, stampPath, size, hash)) return 1;

    HGLOBAL hLoaded = LoadResource(NULL, hRes);
    if (!hLoaded) return 0;
    void* pData = LockResource(hLoaded);
    if (!pData) return 0;

    if (FileMatchesResource(destPath, pData, size)) {
        WriteStampFile(destPath, stampPath, size, hash);
        return 1;
    }

    // Replace only a complete payload; failed updates must preserve the old runtime.
    wchar_t tempPath[MAX_PATH];
    int tempLen = swprintf(tempPath, MAX_PATH, L"%ls.%lu.tmp", destPath, GetCurrentProcessId());
    if (tempLen < 0 || tempLen >= MAX_PATH)
        return 0;

    HANDLE hFile = CreateFileW(tempPath, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (hFile == INVALID_HANDLE_VALUE) {
        return 0;
    }

    DWORD written = 0;
    BOOL ok = WriteFile(hFile, pData, size, &written, NULL);
    CloseHandle(hFile);
    if (ok && written == size &&
        MoveFileExW(tempPath, destPath, MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        WriteStampFile(destPath, stampPath, size, hash);
        return 1;
    }
    DeleteFileW(tempPath);
    // Another simultaneous launch may have unpacked the same payload first.
    if (FileMatchesResource(destPath, pData, size)) {
        WriteStampFile(destPath, stampPath, size, hash);
        return 1;
    }
    return 0;
}

int WINAPI wWinMain(HINSTANCE hInstance, HINSTANCE hPrevInstance, PWSTR pCmdLine, int nCmdShow) {
    (void)hInstance;
    (void)hPrevInstance;
    wchar_t localAppData[MAX_PATH];
    DWORD len = GetEnvironmentVariableW(L"LOCALAPPDATA", localAppData, MAX_PATH);
    if (len == 0 || len >= MAX_PATH) {
        MessageBoxW(NULL, L"Failed to read LOCALAPPDATA environment variable.", L"Schema Launcher", MB_ICONERROR);
        return 1;
    }

    wchar_t targetDir[MAX_PATH];
    int dirLen = swprintf(targetDir, MAX_PATH, L"%ls\\Schema Launcher", localAppData);
    if (dirLen < 0 || dirLen >= MAX_PATH) {
        MessageBoxW(NULL, L"LOCALAPPDATA path is too long.", L"Schema Launcher", MB_ICONERROR);
        return 1;
    }
    CreateDirectoryW(targetDir, NULL);
    dirLen = swprintf(targetDir, MAX_PATH, L"%ls\\Schema Launcher\\app", localAppData);
    if (dirLen < 0 || dirLen >= MAX_PATH) {
        MessageBoxW(NULL, L"LOCALAPPDATA path is too long.", L"Schema Launcher", MB_ICONERROR);
        return 1;
    }
    CreateDirectoryW(targetDir, NULL);

    wchar_t loaderPath[MAX_PATH];
    int loaderLen = swprintf(loaderPath, MAX_PATH, L"%ls\\WebView2Loader.dll", targetDir);
    if (loaderLen < 0 || loaderLen >= MAX_PATH || !WriteResourceToFile(102, loaderPath, LOADER_HASH)) {
        MessageBoxW(NULL, L"Failed to unpack WebView2 runtime components.", L"Schema Launcher", MB_ICONERROR);
        return 10;
    }

    wchar_t coreExePath[MAX_PATH];
    int coreLen = swprintf(coreExePath, MAX_PATH, L"%ls\\Schema Launcher Core.exe", targetDir);
    if (coreLen < 0 || coreLen >= MAX_PATH || !WriteResourceToFile(101, coreExePath, CORE_HASH)) {
        MessageBoxW(NULL, L"Could not update Schema Launcher. Close the running launcher and try again.", L"Schema Launcher", MB_ICONERROR);
        return 11;
    }

    wchar_t cmdLine[4096];
    int cmdLen = (pCmdLine && pCmdLine[0] != L'\0')
        ? swprintf(cmdLine, 4096, L"\"%ls\" %ls", coreExePath, pCmdLine)
        : swprintf(cmdLine, 4096, L"\"%ls\"", coreExePath);
    if (cmdLen < 0 || cmdLen >= 4096) {
        MessageBoxW(NULL, L"Launch command line exceeds maximum length.", L"Schema Launcher", MB_ICONERROR);
        return 1;
    }

    STARTUPINFOW si;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = nCmdShow;

    PROCESS_INFORMATION pi;
    ZeroMemory(&pi, sizeof(pi));

    // The portable executable may have been renamed or moved by the user.
    wchar_t original[MAX_PATH], stamp[32];
    uint64_t originalSize, originalTime;
    DWORD originalLen = GetModuleFileNameW(NULL, original, MAX_PATH);
    SetEnvironmentVariableW(L"SCHEMA_PORTABLE_EXE", NULL);
    SetEnvironmentVariableW(L"SCHEMA_PORTABLE_TIME", NULL);
    if (originalLen && originalLen < MAX_PATH && GetPathSizeAndWriteTime(original, &originalSize, &originalTime)) {
        swprintf(stamp, 32, L"%llu", (unsigned long long)originalTime);
        SetEnvironmentVariableW(L"SCHEMA_PORTABLE_EXE", original);
        SetEnvironmentVariableW(L"SCHEMA_PORTABLE_TIME", stamp);
    }

    if (CreateProcessW(coreExePath, cmdLine, NULL, NULL, FALSE, 0, NULL, targetDir, &si, &pi)) {
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        return 0;
    }

    wchar_t errMsg[512];
    swprintf(errMsg, 512, L"Failed to launch Schema Launcher Core. Error code: %lu", GetLastError());
    MessageBoxW(NULL, errMsg, L"Schema Launcher", MB_ICONERROR);
    return 2;
}
