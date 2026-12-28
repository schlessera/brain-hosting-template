/* Only the installed server can enter the fixed, isolated v1 interpreter. */
#define _GNU_SOURCE
#include <limits.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <unistd.h>

#define PYTHON "/usr/bin/python3"
#define PROGRAM "/usr/local/lib/brain-identity/helper.py"

static int trusted(const char *path) {
    struct stat s;
    return stat(path, &s) == 0 && S_ISREG(s.st_mode) && s.st_uid == 0 &&
           !(s.st_mode & 0022);
}

int main(int argc, char **argv) {
    pid_t parent = getppid();
    if (getuid() != 10001 || geteuid() != 0 || getgid() != 10001 ||
        argc != 4 || strcmp(argv[1], "--brain-worker-identity-v1") ||
        (strcmp(argv[2], "launch") && strcmp(argv[2], "mounts") &&
         strcmp(argv[2], "reader") && strcmp(argv[2], "signal") &&
         strcmp(argv[2], "view") && strcmp(argv[2], "cleanup")) ||
        strspn(argv[3], "0123456789") != strlen(argv[3]))
        return 125;

    long fd = strtol(argv[3], NULL, 10);
    int kind, domain;
    struct ucred peer;
    socklen_t len = sizeof(kind), peerlen = sizeof(peer);
    if (fd < 3 || fd > INT_MAX ||
        getsockopt(fd, SOL_SOCKET, SO_TYPE, &kind, &len) || kind != SOCK_SEQPACKET ||
        getsockopt(fd, SOL_SOCKET, SO_DOMAIN, &domain, &len) || domain != AF_UNIX ||
        getsockopt(fd, SOL_SOCKET, SO_PEERCRED, &peer, &peerlen) ||
        peer.uid != 10001 || peer.pid != parent ||
        !trusted(PYTHON) || !trusted(PROGRAM))
        return 125;

    /* Changing credentials clears PDEATHSIG. Re-arm and check for the gap
       here, then again at the final worker transition. */
    if (chdir("/") || clearenv() || setresgid(0, 0, 0) || setresuid(0, 0, 0) ||
        prctl(PR_SET_PDEATHSIG, SIGKILL) || getppid() != parent)
        return 125;
    umask(0077);
    alarm(5);
    char *command[] = {PYTHON, "-I", "-S", "-B", PROGRAM, argv[2], argv[3], NULL};
    execv(PYTHON, command);
    return 125;
}
