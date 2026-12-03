#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

#define OLD_UID 1001
#define NEW_UID 20002
#define DEFAULT_ROOT "/var/lib/lokr/resumes"

struct entry {
  int fd;
  uid_t uid;
  mode_t mode;
};

static void fail(const char *message) {
  fprintf(stderr, "resume-ownership: %s\n", message);
  exit(1);
}

static int valid_name(const char *name) {
  if (strlen(name) != 64) return 0;
  for (size_t i = 0; i < 64; i++) {
    if (!((name[i] >= '0' && name[i] <= '9') ||
          (name[i] >= 'a' && name[i] <= 'f'))) return 0;
  }
  return 1;
}

static void migrate(const struct entry *entry) {
  if (entry->uid == NEW_UID) return;
  /* chown may clear set-ID bits, so restore the original mode afterwards. */
  if (fchown(entry->fd, NEW_UID, (gid_t)-1) < 0 ||
      fchmod(entry->fd, entry->mode & 07777) < 0)
    fail("could not change ownership or restore mode; rerun after correcting the error");
}

int main(int argc, char **argv) {
  if (argc > 2) fail("usage: resume-ownership [volume-root]");
  if (geteuid() != 0) fail("must run as root with the app and worker stopped");
  const char *path = argc == 2 ? argv[1] : DEFAULT_ROOT;
  int root = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (root < 0) fail("cannot open volume root as a directory without following symlinks");
  struct stat st;
  if (fstat(root, &st) < 0) fail("cannot stat volume root");
  dev_t root_device = st.st_dev;
  int fresh = st.st_uid == 0;
  if (!fresh && st.st_uid != OLD_UID && st.st_uid != NEW_UID)
    fail("unexpected volume root owner");
  struct entry root_entry = {root, st.st_uid, st.st_mode};

  int scan_fd = openat(root, ".", O_RDONLY | O_DIRECTORY | O_CLOEXEC);
  if (scan_fd < 0) fail("cannot scan volume root");
  DIR *dir = fdopendir(scan_fd);
  if (!dir) fail("cannot scan volume root");
  struct entry *entries = NULL;
  size_t count = 0, capacity = 0;
  for (;;) {
    errno = 0;
    struct dirent *de = readdir(dir);
    if (!de) {
      if (errno) fail("cannot read volume root");
      break;
    }
    if (!strcmp(de->d_name, ".") || !strcmp(de->d_name, "..")) continue;
    if (fresh) fail("root-owned volume must be empty before initialization");
    if (!valid_name(de->d_name)) fail("unexpected volume entry name");
    if (fstatat(root, de->d_name, &st, AT_SYMLINK_NOFOLLOW) < 0 ||
        !S_ISREG(st.st_mode) || st.st_nlink != 1 || st.st_dev != root_device)
      fail("volume entry must be an unlinked-to-elsewhere regular file on the volume");
    int fd = openat(root, de->d_name, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) fail("cannot open volume entry without following symlinks");
    if (fstat(fd, &st) < 0 || !S_ISREG(st.st_mode) || st.st_nlink != 1)
      fail("volume entry must be an unlinked-to-elsewhere regular file");
    if (st.st_dev != root_device) fail("volume entry is on a different filesystem");
    if (st.st_uid != OLD_UID && st.st_uid != NEW_UID)
      fail("unexpected volume entry owner");
    if (count == capacity) {
      size_t next = capacity ? capacity * 2 : 32;
      if (next < capacity || next > SIZE_MAX / sizeof(*entries)) fail("too many volume entries");
      struct entry *grown = realloc(entries, next * sizeof(*entries));
      if (!grown) fail("cannot retain validated entries");
      entries = grown;
      capacity = next;
    }
    entries[count++] = (struct entry){fd, st.st_uid, st.st_mode};
  }
  if (closedir(dir) < 0) fail("cannot close volume scan");

  /* All entries are validated and held open before any ownership is changed.
     The volume must remain offline throughout validation and migration. */
  for (size_t i = 0; i < count; i++) migrate(&entries[i]);
  if (fresh) {
    if (fchmod(root, 0700) < 0 || fchown(root, NEW_UID, (gid_t)-1) < 0)
      fail("could not initialize volume root; rerun after correcting the error");
  } else {
    migrate(&root_entry);
  }
  for (size_t i = 0; i < count; i++) close(entries[i].fd);
  free(entries);
  close(root);
  return 0;
}
