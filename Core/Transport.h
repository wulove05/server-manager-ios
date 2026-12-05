#pragma once
#include <stddef.h>
#include <stdint.h>
typedef struct SMConnection SMConnection;
SMConnection *sm_create(void);
int sm_connect(SMConnection *c, const char *host, int port, uint8_t fingerprint[32]);
int sm_login(SMConnection *c, const char *user, const char *secret, int is_key, const char *passphrase, int cols, int rows);
int sm_receive(SMConnection *c, uint8_t *bytes, size_t capacity);
int sm_send(SMConnection *c, const uint8_t *bytes, size_t count);
int sm_resize(SMConnection *c, int cols, int rows);
int sm_check(SMConnection *c, int check, const char *logpath, uint8_t *bytes, size_t capacity);
const char *sm_error(SMConnection *c);
void sm_destroy(SMConnection *c);
