#define _GNU_SOURCE
#include <sys/socket.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <sys/resource.h>
#include <sys/types.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <sys/syscall.h>
#include <sys/prctl.h>
#include <dirent.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <fcntl.h>
#include <errno.h>
#include <time.h>
#include <stdio.h>

#define SOCKET_PATH "/run/lokr-parser/parser.sock"
#define SOCKET_DIR "/run/lokr-parser"
#define PARSER_UID 20001
#define PARSER_GID 21000
#define FRAME_MAX 65536
#define INPUT_MAX (10U * 1024 * 1024)
#define OUTPUT_MAX (5U * 1024 * 1024 + FRAME_MAX + 4)

static volatile sig_atomic_t stopping;
static void stop(int sig) { (void)sig; stopping = 1; }
static long long now_ms(void) { struct timespec t; if (clock_gettime(CLOCK_MONOTONIC, &t)) _exit(1); return (long long)t.tv_sec * 1000 + t.tv_nsec / 1000000; }
static int socket_ok(const struct stat *s) { return S_ISSOCK(s->st_mode) && s->st_uid == PARSER_UID && s->st_gid == PARSER_GID && (s->st_mode & 07777) == 0660; }
static int send_frame(int fd, const char *json) {
  size_t n = strlen(json); unsigned char head[4] = {(unsigned char)(n >> 24), (unsigned char)(n >> 16), (unsigned char)(n >> 8), (unsigned char)n};
  struct iovec v[2] = {{head, 4}, {(void *)json, n}}; struct msghdr m = {.msg_iov = v, .msg_iovlen = 2};
  return sendmsg(fd, &m, MSG_NOSIGNAL) == (ssize_t)(n + 4) ? 0 : -1;
}
static int waitfd(int fd, short events, int client, long long deadline) {
  for (;;) {
    long long left = deadline - now_ms(); if (stopping || left <= 0) return -1;
    struct pollfd p[2] = {{fd, events, 0}, {client, POLLRDHUP, 0}};
    int n = poll(p, client >= 0 && client != fd ? 2 : 1, left > 1000 ? 1000 : (int)left);
    if (n < 0) { if (errno == EINTR) continue; return -1; }
    if (client >= 0 && client != fd && (p[1].revents & (POLLHUP | POLLRDHUP | POLLERR | POLLNVAL))) return -1;
    if (p[0].revents & events) return 0;
    if (p[0].revents & (POLLHUP | POLLRDHUP | POLLERR | POLLNVAL)) return -1;
  }
}
static int read_exact(int fd, void *data, size_t size, int client, long long deadline) {
  size_t off = 0; while (off < size) { if (waitfd(fd, POLLIN, client, deadline)) return -1; ssize_t n = read(fd, (char *)data + off, size - off); if (n <= 0) { if (n < 0 && (errno == EINTR || errno == EAGAIN)) continue; return -1; } off += (size_t)n; } return 0;
}
static int write_exact(int fd, const void *data, size_t size, int client, long long deadline) {
  size_t off = 0; while (off < size) { if (waitfd(fd, POLLOUT, client, deadline)) return -1; ssize_t n = write(fd, (const char *)data + off, size - off); if (n <= 0) { if (n < 0 && (errno == EINTR || errno == EAGAIN)) continue; return -1; } off += (size_t)n; } return 0;
}
static int limit(int kind, rlim_t value) { struct rlimit r = {value, value}; return setrlimit(kind, &r); }
static int write_result(int fd, const void *data, size_t size, long long deadline) {
  size_t off = 0;
  while (off < size) {
    long long left = deadline - now_ms(); if (stopping || left <= 0) return -1;
    struct pollfd p = {fd, POLLIN | POLLOUT | POLLRDHUP, 0};
    int n = poll(&p, 1, left > 1000 ? 1000 : (int)left);
    if (n < 0) { if (errno == EINTR) continue; return -1; }
    if (p.revents & (POLLIN | POLLRDHUP | POLLHUP | POLLERR | POLLNVAL)) return -1;
    if (p.revents & POLLOUT) {
      ssize_t written = write(fd, (const char *)data + off, size - off);
      if (written > 0) off += (size_t)written;
      else if (written < 0 && errno != EAGAIN && errno != EINTR) return -1;
    }
  }
  return 0;
}
static void remove_dir_contents(int fd) {
  DIR *dir = fdopendir(fd); if (!dir) { close(fd); return; }
  struct dirent *e; while ((e = readdir(dir))) {
    if (!strcmp(e->d_name, ".") || !strcmp(e->d_name, "..")) continue;
    int sub = openat(dirfd(dir), e->d_name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
    if (sub >= 0) { remove_dir_contents(sub); unlinkat(dirfd(dir), e->d_name, AT_REMOVEDIR); }
    else unlinkat(dirfd(dir), e->d_name, 0);
  }
  closedir(dir);
}
static void cleanup(const char *path) { int fd = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC); if (fd >= 0) remove_dir_contents(fd); rmdir(path); }
static void reap_child(pid_t pid) {
  kill(-pid, SIGTERM); long long end = now_ms() + 2000;
  while (now_ms() < end) { pid_t r = waitpid(pid, NULL, WNOHANG); if (r == pid || (r < 0 && errno == ECHILD)) { kill(-pid, SIGKILL); return; } struct timespec pause = {0, 20000000}; nanosleep(&pause, NULL); }
  kill(-pid, SIGKILL); while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
}
static int self_test(void) {
  char scratch[] = "/tmp/lokr-selftest-XXXXXX";
  if (!mkdtemp(scratch)) return -1;
  pid_t parent = getpid(), pid = fork(); int result = -1;
  if (pid == 0) {
    if (prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != parent || setpgid(0, 0) || chdir(scratch)) _exit(1);
    int fd = open("/dev/null", O_RDWR | O_CLOEXEC);
    if (fd < 0 || dup2(fd, 0) < 0 || dup2(fd, 1) < 0 || dup2(fd, 2) < 0 ||
        syscall(SYS_close_range, 3U, ~0U, 0U) || limit(RLIMIT_CPU, 30) ||
        limit(RLIMIT_AS, (rlim_t)2 * 1024 * 1024 * 1024) || limit(RLIMIT_FSIZE, INPUT_MAX)) _exit(1);
    char tmp[128], home[128];
    if (snprintf(tmp, sizeof(tmp), "TMPDIR=%s", scratch) >= (int)sizeof(tmp) ||
        snprintf(home, sizeof(home), "HOME=%s", scratch) >= (int)sizeof(home)) _exit(1);
    char *const env[] = {"PATH=/usr/local/bin:/usr/bin:/bin", tmp, home, NULL};
    char *const args[] = {"/usr/local/bin/node", "/app/apps/document-parser/src/child.js", "--self-test", NULL};
    execve(args[0], args, env); _exit(1);
  }
  if (pid > 0) {
    setpgid(pid, pid); long long deadline = now_ms() + 30000;
    while (!stopping && now_ms() < deadline) {
      int status; pid_t r = waitpid(pid, &status, WNOHANG);
      if (r == pid) { result = WIFEXITED(status) && WEXITSTATUS(status) == 0 ? 0 : -1; pid = -1; break; }
      if (r < 0 && errno != EINTR) break;
      struct timespec pause = {0, 20000000}; nanosleep(&pause, NULL);
    }
    if (pid > 0) reap_child(pid);
  }
  cleanup(scratch); return result;
}
static void handle(int client) {
  long long deadline = now_ms() + 30000; char scratch[] = "/tmp/lokr-parser-XXXXXX"; pid_t pid = -1;
  unsigned char header[4], buf[65536];
  if (send_frame(client, "{\"version\":1,\"type\":\"hello\"}") || read_exact(client, header, 4, -1, deadline)) return;
  uint32_t size = ((uint32_t)header[0] << 24) | ((uint32_t)header[1] << 16) | ((uint32_t)header[2] << 8) | header[3];
  if (!size || size > FRAME_MAX || read_exact(client, buf, size, -1, deadline)) return;
  int in[2] = {-1,-1}, out[2] = {-1,-1}, ack[2] = {-1,-1};
  unsigned char *result = NULL; size_t capacity = 0;
  if (!mkdtemp(scratch)) return;
  if (pipe2(in, O_CLOEXEC) || pipe2(out, O_CLOEXEC) || pipe2(ack, O_CLOEXEC)) goto done;
  pid_t parent = getpid(); pid = fork();
  if (pid < 0) goto done;
  if (!pid) {
    if (prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != parent || setpgid(0, 0) || chdir(scratch) || dup2(in[0], 0) < 0 || dup2(out[1], 1) < 0 || dup2(ack[1], 3) < 0) _exit(1);
    int nullfd = open("/dev/null", O_WRONLY | O_CLOEXEC); if (nullfd < 0 || dup2(nullfd, 2) < 0) _exit(1);
    if (syscall(SYS_close_range, 4U, ~0U, 0U) || limit(RLIMIT_CPU, 30) || limit(RLIMIT_AS, (rlim_t)2 * 1024 * 1024 * 1024) || limit(RLIMIT_FSIZE, INPUT_MAX)) _exit(1);
    char tmp[128], home[128];
    if (snprintf(tmp, sizeof(tmp), "TMPDIR=%s", scratch) >= (int)sizeof(tmp) ||
        snprintf(home, sizeof(home), "HOME=%s", scratch) >= (int)sizeof(home)) _exit(1);
    char *const env[] = {"PATH=/usr/local/bin:/usr/bin:/bin", tmp, home, NULL};
    char *const args[] = {"/usr/local/bin/node", "/app/apps/document-parser/src/child.js", NULL};
    execve(args[0], args, env); _exit(1);
  }
  setpgid(pid, pid); close(in[0]); in[0] = -1; close(out[1]); out[1] = -1; close(ack[1]); ack[1] = -1;
  if (write_exact(in[1], header, 4, client, deadline) || write_exact(in[1], buf, size, client, deadline)) goto done;
  if (read_exact(ack[0], header, 4, client, deadline)) goto done;
  size = ((uint32_t)header[0] << 24) | ((uint32_t)header[1] << 16) | ((uint32_t)header[2] << 8) | header[3];
  if (size > INPUT_MAX) goto done;
  while (size) { size_t chunk = size < sizeof(buf) ? size : sizeof(buf); if (read_exact(client, buf, chunk, -1, deadline) || write_exact(in[1], buf, chunk, client, deadline)) goto done; size -= (uint32_t)chunk; }
  close(in[1]); in[1] = -1;
  size_t total = 0;
  for (;;) {
    long long left = deadline - now_ms(); if (stopping || left <= 0) goto done;
    struct pollfd p[2] = {{client, POLLIN | POLLRDHUP, 0}, {out[0], POLLIN, 0}};
    int r = poll(p, 2, left > 1000 ? 1000 : (int)left); if (r < 0) { if (errno == EINTR) continue; goto done; }
    if (p[0].revents & (POLLIN | POLLHUP | POLLRDHUP | POLLERR | POLLNVAL)) goto done;
    if (p[1].revents & (POLLIN | POLLHUP)) {
      ssize_t n = read(out[0], buf, sizeof(buf)); if (n < 0) { if (errno == EINTR || errno == EAGAIN) continue; goto done; }
      if (!n) break;
      if ((size_t)n > OUTPUT_MAX - total) goto done;
      size_t required = total + (size_t)n;
      if (required > capacity) {
        size_t next = capacity ? capacity * 2 : sizeof(buf);
        if (next < required) next = required;
        if (next > OUTPUT_MAX) next = OUTPUT_MAX;
        unsigned char *grown = realloc(result, next); if (!grown) goto done;
        result = grown; capacity = next;
      }
      memcpy(result + total, buf, (size_t)n); total = required;
    }
    if (p[1].revents & (POLLERR | POLLNVAL)) goto done;
  }
  for (;;) {
    int status; pid_t r = waitpid(pid, &status, WNOHANG);
    if (r == pid) {
      kill(-pid, SIGKILL); pid = -1;
      if (!WIFEXITED(status) || WEXITSTATUS(status) != 0 || !total) goto done;
      break;
    }
    if (r < 0 && errno != EINTR) goto done;
    if (stopping || now_ms() >= deadline) goto done;
    struct pollfd p = {client, POLLIN | POLLRDHUP, 0};
    r = poll(&p, 1, 20);
    if (r < 0 && errno != EINTR) goto done;
    if (r > 0 && (p.revents & (POLLIN | POLLRDHUP | POLLHUP | POLLERR | POLLNVAL))) goto done;
  }
  if (write_result(client, result, total, deadline)) goto done;
done:
  if (pid > 0) reap_child(pid);
  free(result);
  for (int i = 0; i < 2; i++) { if (in[i] >= 0) close(in[i]); if (out[i] >= 0) close(out[i]); if (ack[i] >= 0) close(ack[i]); }
  cleanup(scratch);
}
int main(void) {
  signal(SIGPIPE, SIG_IGN); struct sigaction sa = {.sa_handler = stop}; sigemptyset(&sa.sa_mask); sigaction(SIGTERM, &sa, NULL); sigaction(SIGINT, &sa, NULL);
  if (getuid() != PARSER_UID || geteuid() != PARSER_UID || getgid() != PARSER_GID || getegid() != PARSER_GID) return 1;
  int pair[2]; struct ucred cred; socklen_t len = sizeof(cred);
  if (socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, pair) || getsockopt(pair[0], SOL_SOCKET, SO_PEERCRED, &cred, &len) || len != sizeof(cred) || cred.uid != PARSER_UID) return 1;
  close(pair[0]); close(pair[1]);
  int directory = open(SOCKET_DIR, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  struct stat st; if (directory < 0 || fstat(directory, &st) || !S_ISDIR(st.st_mode) || st.st_uid != PARSER_UID || st.st_gid != PARSER_GID || (st.st_mode & 07777) != 0770 || flock(directory, LOCK_EX | LOCK_NB)) return 1;
  if (self_test()) return 1;
  if (!lstat(SOCKET_PATH, &st)) { if (!socket_ok(&st) || unlink(SOCKET_PATH)) return 1; } else if (errno != ENOENT) return 1;
  int listener = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC | SOCK_NONBLOCK, 0); if (listener < 0) return 1;
  struct sockaddr_un addr = {.sun_family = AF_UNIX, .sun_path = SOCKET_PATH};
  umask(0117);
  if (bind(listener, (struct sockaddr *)&addr, sizeof(addr))) return 1;
  umask(0077);
  if (lstat(SOCKET_PATH, &st) || !socket_ok(&st) || listen(listener, 16)) return 1;
  pid_t active = -1;
  while (!stopping) {
    if (active > 0 && waitpid(active, NULL, WNOHANG) == active) active = -1;
    struct pollfd p = {listener, POLLIN, 0}; int n = poll(&p, 1, 250); if (n < 0) { if (errno == EINTR) continue; break; } if (!n) continue;
    int client = accept4(listener, NULL, NULL, SOCK_CLOEXEC | SOCK_NONBLOCK); if (client < 0) continue;
    len = sizeof(cred); if (getsockopt(client, SOL_SOCKET, SO_PEERCRED, &cred, &len) || len != sizeof(cred)) { close(client); continue; }
    if (cred.uid == PARSER_UID) { send_frame(client, "{\"version\":1,\"type\":\"hello\"}"); close(client); continue; }
    if (cred.uid < 20002 || cred.uid > 20005) { close(client); continue; }
    if (active > 0) { send_frame(client, "{\"version\":1,\"type\":\"busy\"}"); close(client); continue; }
    pid_t parent = getpid(); active = fork();
    if (!active) { if (prctl(PR_SET_PDEATHSIG, SIGTERM) || getppid() != parent) _exit(1); close(listener); handle(client); close(client); _exit(0); }
    close(client); if (active < 0) active = -1;
  }
  close(listener); if (active > 0) { kill(active, SIGTERM); while (waitpid(active, NULL, 0) < 0 && errno == EINTR) {} }
  if (!lstat(SOCKET_PATH, &st) && socket_ok(&st)) unlink(SOCKET_PATH);
  return 0;
}
