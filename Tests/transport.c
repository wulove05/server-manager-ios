#include "../Core/Transport.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
int main(int argc, char **argv) {
    if (argc != 5) return 2;
    char key[16384] = {0};
    FILE *f = fopen(argv[3], "r");
    if (!f) return 2;
    fread(key, 1, sizeof(key)-1, f); fclose(f);
    SMConnection *c = sm_create();
    uint8_t hash[32], out[16384] = {0};
    if (!c || sm_connect(c, "127.0.0.1", atoi(argv[1]), hash)) goto fail;
    char hex[65];
    for (int i=0;i<32;i++) snprintf(hex+i*2,3,"%02x",hash[i]);
    if (strcmp(hex,argv[4])) { fputs("fingerprint mismatch\n",stderr); return 1; }
    if (sm_login(c, argv[2], key, 1, "", 80, 24) || sm_resize(c, 98, 30)) goto fail;
    const char *command = "printf 'transport-%s\\n' verified\n";
    if (sm_send(c, (const uint8_t*)command, strlen(command))) goto fail;
    int used=0;
    for (int i=0;i<200 && used<16000;i++) {
        int n=sm_receive(c,out+used,16383-used); if(n<0)goto fail; used+=n;
        if(strstr((char*)out,"transport-verified"))break;
        usleep(20000);
    }
    if(!strstr((char*)out,"transport-verified"))return 1;
    int n=sm_check(c,0,"",out,16383); if(n<=0)goto fail; out[n]=0;
    if(!strstr((char*)out,"Filesystem"))return 1;
    if(sm_check(c,2,"/tmp/bad'path",out,16383)>=0)return 1;
    if(sm_check(c,99,"",out,16383)>=0)return 1;
    sm_destroy(c);
    puts("PASS fingerprint, private-key authentication, PTY, resize, terminal I/O, disk check and invalid check rejection");
    return 0;
fail:
    fprintf(stderr,"%s\n",c?sm_error(c):"allocation failed"); sm_destroy(c);return 1;
}
