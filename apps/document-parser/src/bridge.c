#define _GNU_SOURCE
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <poll.h>
#include <unistd.h>
#include <fcntl.h>
#include <signal.h>
#include <errno.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>

#define SOCKET_PATH "/run/lokr-parser/parser.sock"
#define PARSER_UID 20001
#define PARSER_GID 21000

static int valid_socket(struct stat *s) {
  return S_ISSOCK(s->st_mode) && s->st_uid == PARSER_UID && s->st_gid == PARSER_GID && (s->st_mode & 07777) == 0660;
}
static int nonblock(int fd) { int f = fcntl(fd, F_GETFL); return f < 0 || fcntl(fd, F_SETFL, f | O_NONBLOCK) < 0 ? -1 : 0; }
int main(int argc, char **argv) {
  int health = argc == 2 && strcmp(argv[1], "--health") == 0;
  if (argc != 1 && !health) return 1;
  signal(SIGPIPE, SIG_IGN);
  struct stat before, after;
  if (lstat(SOCKET_PATH, &before) || !valid_socket(&before)) return 1;
  int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (fd < 0) return 1;
  struct sockaddr_un addr = { .sun_family = AF_UNIX, .sun_path = SOCKET_PATH };
  if (connect(fd, (struct sockaddr *)&addr, sizeof(addr))) return 1;
  struct ucred peer; socklen_t n = sizeof(peer);
  if (getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &peer, &n) || n != sizeof(peer) || peer.uid != PARSER_UID ||
      lstat(SOCKET_PATH, &after) || !valid_socket(&after) || before.st_dev != after.st_dev || before.st_ino != after.st_ino) return 1;
  if (health) {
    const char expected[] = "\0\0\0\x1c{\"version\":1,\"type\":\"hello\"}";
    char data[sizeof(expected)-1]; size_t off = 0;
    while (off < sizeof(data)) { ssize_t r = read(fd, data + off, sizeof(data) - off); if (r <= 0) return 1; off += (size_t)r; }
    char extra; return memcmp(data, expected, sizeof(data)) != 0 || read(fd, &extra, 1) != 0;
  }
  if (nonblock(fd) || nonblock(STDIN_FILENO) || nonblock(STDOUT_FILENO)) return 1;
  unsigned char in[65536], out[65536]; size_t il = 0, ip = 0, ol = 0, op = 0; int ineof = 0, sockeof = 0;
  for (;;) {
    if (sockeof && op == ol) return 0;
    struct pollfd p[3] = {{STDIN_FILENO, 0, 0}, {fd, 0, 0}, {STDOUT_FILENO, 0, 0}};
    if (!ineof && ip == il) p[0].events = POLLIN;
    if (!sockeof && op == ol) p[1].events |= POLLIN;
    if (ip < il) p[1].events |= POLLOUT;
    if (op < ol) p[2].events = POLLOUT;
    int ready = poll(p, 3, -1); if (ready < 0) { if (errno == EINTR) continue; return 1; }
    if (!ineof && ip == il && (p[0].revents & (POLLIN | POLLHUP))) { ssize_t r = read(0, in, sizeof(in)); if (r > 0) { il = (size_t)r; ip = 0; } else if (!r) ineof = 1; else if (errno != EAGAIN && errno != EINTR) return 1; }
    if (p[1].revents & POLLOUT) { ssize_t w = write(fd, in + ip, il - ip); if (w > 0) ip += (size_t)w; else if (w < 0 && errno != EAGAIN && errno != EINTR) return 1; }
    if (!sockeof && op == ol && (p[1].revents & (POLLIN | POLLHUP))) { ssize_t r = read(fd, out, sizeof(out)); if (r > 0) { ol = (size_t)r; op = 0; } else if (!r) sockeof = 1; else if (errno != EAGAIN && errno != EINTR) return 1; }
    if (p[2].revents & POLLOUT) { ssize_t w = write(1, out + op, ol - op); if (w > 0) op += (size_t)w; else if (w < 0 && errno != EAGAIN && errno != EINTR) return 1; }
    if (((p[1].revents | p[2].revents) & (POLLERR | POLLNVAL)) || (p[2].revents & POLLHUP)) return 1;
  }
}
