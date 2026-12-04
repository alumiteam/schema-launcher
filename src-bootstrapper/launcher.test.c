#define CORE_HASH 1ULL
#define LOADER_HASH 2ULL
#include "launcher.c"
#include <assert.h>

int main(void) {
    wchar_t directory[MAX_PATH], path[MAX_PATH];
    assert(GetTempPathW(MAX_PATH, directory));
    assert(GetTempFileNameW(directory, L"sch", 0, path));
    assert(WriteResourceToFile(101, path, CORE_HASH));

    HANDLE file = CreateFileW(path, GENERIC_READ | FILE_WRITE_ATTRIBUTES,
                              FILE_SHARE_READ, NULL, OPEN_EXISTING, 0, NULL);
    assert(file != INVALID_HANDLE_VALUE);
    FILETIME marker = { 0, 30000000 }, actual;
    assert(SetFileTime(file, NULL, NULL, &marker));
    // An unchanged payload works even when the runtime is locked against writes.
    assert(WriteResourceToFile(101, path, CORE_HASH));
    assert(GetFileTime(file, NULL, NULL, &actual));
    assert(CompareFileTime(&marker, &actual) == 0);
    // A failed replacement preserves the current payload.
    assert(!WriteResourceToFile(102, path, LOADER_HASH));
    assert(WriteResourceToFile(101, path, CORE_HASH));
    CloseHandle(file);

    assert(WriteResourceToFile(102, path, LOADER_HASH));
    assert(WriteResourceToFile(101, path, CORE_HASH));
    HRSRC resource = FindResourceW(NULL, MAKEINTRESOURCEW(101), (LPCWSTR)10);
    DWORD size = SizeofResource(NULL, resource);
    void* data = LockResource(LoadResource(NULL, resource));
    assert(FileMatchesResource(path, data, size));

    // Detect same-size corruption, then truncated payloads.
    file = CreateFileW(path, GENERIC_WRITE, 0, NULL, OPEN_EXISTING, 0, NULL);
    assert(file != INVALID_HANDLE_VALUE);
    BYTE changed = ((BYTE*)data)[0] ^ 0xff;
    DWORD written;
    assert(WriteFile(file, &changed, 1, &written, NULL) && written == 1);
    FILETIME corruptMarker = { 0, 40000000 };
    assert(SetFileTime(file, NULL, NULL, &corruptMarker));
    CloseHandle(file);
    assert(!FileMatchesResource(path, data, size));
    assert(WriteResourceToFile(101, path, CORE_HASH));
    assert(FileMatchesResource(path, data, size));
    file = CreateFileW(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, 0, NULL);
    assert(file != INVALID_HANDLE_VALUE);
    CloseHandle(file);
    assert(WriteResourceToFile(101, path, CORE_HASH));
    assert(FileMatchesResource(path, data, size));
    wchar_t stampPath[MAX_PATH];
    swprintf(stampPath, MAX_PATH, L"%ls.stamp", path);
    DeleteFileW(stampPath);
    assert(DeleteFileW(path));
    puts("Bootstrapper checks passed");
    return 0;
}
