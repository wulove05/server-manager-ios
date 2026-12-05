#include "Transport.h"
#include <libssh2.h>
#include <arpa/inet.h>
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <netdb.h>
#include <poll.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

struct SMConnection {
    int fd;
    LIBSSH2_SESSION *session;
    LIBSSH2_CHANNEL *shell;
    char error[256];
};
static pthread_once_t once = PTHREAD_ONCE_INIT;
static int init_status;
static void initialize(void) { init_status = libssh2_init(0); }
static int fail(SMConnection *c, const char *message) {
    snprintf(c->error, sizeof(c->error), "%s", message);
    return -1;
}
SMConnection *sm_create(void) {
    pthread_once(&once, initialize);
    SMConnection *c = calloc(1, sizeof(*c));
    if (c) c->fd = -1;
    return c;
}
const char *sm_error(SMConnection *c) { return c->error; }
static int dial(const struct addrinfo *a) {
    int fd = socket(a->ai_family, a->ai_socktype, a->ai_protocol);
    if (fd < 0) return -1;
#ifdef SO_NOSIGPIPE
    int one = 1;
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof(one));
#endif
    int flags = fcntl(fd, F_GETFL, 0);
    if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) < 0) goto failed;
    if (connect(fd, a->ai_addr, a->ai_addrlen) < 0) {
        if (errno != EINPROGRESS) goto failed;
        struct pollfd p = { fd, POLLOUT, 0 };
        int error = -1;
        socklen_t size = sizeof(error);
        if (poll(&p, 1, 8000) <= 0 || getsockopt(fd, SOL_SOCKET, SO_ERROR, &error, &size) || error) goto failed;
    }
    return fd;
failed:
    close(fd);
    return -1;
}
int sm_connect(SMConnection *c, const char *host, int port, uint8_t fingerprint[32]) {
    if (init_status || port < 1 || port > 65535) return fail(c, "SSH 初始化或端口无效");
    struct addrinfo hints = {0}, *list = NULL;
    hints.ai_socktype = SOCK_STREAM;
    char service[8];
    snprintf(service, sizeof(service), "%d", port);
    if (getaddrinfo(host, service, &hints, &list)) return fail(c, "无法解析主机地址");
    for (struct addrinfo *a = list; a && c->fd < 0; a = a->ai_next) c->fd = dial(a);
    freeaddrinfo(list);
    if (c->fd < 0) return fail(c, "连接失败，请检查地址、端口和网络");
    c->session = libssh2_session_init();
    if (!c->session) return fail(c, "无法创建 SSH 会话");
    libssh2_session_set_timeout(c->session, 10000);
    if (libssh2_session_handshake(c->session, c->fd)) return fail(c, "SSH 握手失败");
    const char *hash = libssh2_hostkey_hash(c->session, LIBSSH2_HOSTKEY_HASH_SHA256);
    if (!hash) return fail(c, "无法获取主机指纹");
    memcpy(fingerprint, hash, 32);
    return 0;
}
int sm_login(SMConnection *c, const char *user, const char *secret, int is_key, const char *passphrase, int cols, int rows) {
    int result = is_key ? libssh2_userauth_publickey_frommemory(c->session, user, strlen(user), NULL, 0, secret, strlen(secret), passphrase)
                        : libssh2_userauth_password(c->session, user, secret);
    if (result) return fail(c, "认证失败，请检查用户名、密码、私钥或私钥口令");
    c->shell = libssh2_channel_open_session(c->session);
    if (!c->shell || libssh2_channel_request_pty_ex(c->shell, "xterm-256color", 14, NULL, 0, cols, rows, 0, 0)
        || libssh2_channel_shell(c->shell)) return fail(c, "服务器未能打开交互式终端");
    libssh2_session_set_blocking(c->session, 0);
    return 0;
}
int sm_receive(SMConnection *c, uint8_t *bytes, size_t capacity) {
    ssize_t n = libssh2_channel_read(c->shell, (char *)bytes, capacity);
    if (n > 0) return (int)n;
    if ((n == 0 || n == LIBSSH2_ERROR_EAGAIN) && !libssh2_channel_eof(c->shell)) return 0;
    return fail(c, "SSH 连接已结束");
}
int sm_send(SMConnection *c, const uint8_t *bytes, size_t count) {
    libssh2_session_set_blocking(c->session, 1);
    size_t offset = 0;
    while (offset < count) {
        ssize_t n = libssh2_channel_write(c->shell, (const char *)bytes + offset, count - offset);
        if (n <= 0) break;
        offset += (size_t)n;
    }
    libssh2_session_set_blocking(c->session, 0);
    return offset == count ? 0 : fail(c, "终端写入中断");
}
int sm_resize(SMConnection *c, int cols, int rows) {
    libssh2_session_set_blocking(c->session, 1);
    int rc = libssh2_channel_request_pty_size(c->shell, cols, rows);
    libssh2_session_set_blocking(c->session, 0);
    return rc;
}
int sm_check(SMConnection *c, int check, const char *logpath, uint8_t *bytes, size_t capacity) {
    const char *command;
    char log_command[600];
    switch (check) {
        case 0: command = "LC_ALL=C df -hP"; break;
        case 1: command = "systemctl is-active nginx"; break;
        case 2:
            if (!logpath || logpath[0] != '/' || strlen(logpath) > 480 ||
                strspn(logpath, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_-.") != strlen(logpath))
                return fail(c, "日志路径只能使用绝对路径和常规文件名字符");
            snprintf(log_command, sizeof(log_command), "tail -n 40 -- '%s'", logpath);
            command = log_command;
            break;
        default: return fail(c, "未知检查项");
    }
    libssh2_session_set_blocking(c->session, 1);
    LIBSSH2_CHANNEL *ch = libssh2_channel_open_session(c->session);
    int count = -1;
    if (ch && !libssh2_channel_handle_extended_data2(ch, LIBSSH2_CHANNEL_EXTENDED_DATA_MERGE)
        && !libssh2_channel_exec(ch, command)) {
        count = 0;
        time_t end = time(NULL) + 12;
        while ((size_t)count < capacity && time(NULL) < end) {
            ssize_t n = libssh2_channel_read(ch, (char *)bytes + count, capacity - (size_t)count);
            if (n == 0) break;
            if (n < 0) { count = -1; break; }
            count += (int)n;
        }
    }
    if (ch) { libssh2_channel_close(ch); libssh2_channel_free(ch); }
    libssh2_session_set_blocking(c->session, 0);
    return count < 0 ? fail(c, "检查失败或超时") : count;
}
void sm_destroy(SMConnection *c) {
    if (!c) return;
    if (c->fd >= 0) shutdown(c->fd, SHUT_RDWR);
    if (c->session) libssh2_session_set_blocking(c->session, 1);
    if (c->shell) libssh2_channel_free(c->shell);
    if (c->session) libssh2_session_free(c->session);
    if (c->fd >= 0) close(c->fd);
    free(c);
}
