#include <stdio.h>
#include <string.h>
#include <ctype.h>
int palin(const char *s) { int i = 0, j = strlen(s) - 1; while (i < j) if (s[i++] != s[j--]) return 0; return 1; }
int main() {
    char s[50] = "Hello", t[] = "world";
    strcat(s, ", "); strcat(s, t);
    printf("%s %lu %lu\n", s, strlen(s), sizeof(t));
    for (int i = 0; s[i] != '\0'; i++) s[i] = toupper(s[i]);
    puts(s);
    char *names[] = {"ram", "sita", "gita"};
    for (int i = 0; i < 3; i++) printf("[%-6s|%6s|%.2s]\n", names[i], names[i], names[i]);
    printf("%d %d\n", palin("madam"), palin("nope"));
    printf("%d %d\n", strcmp("abc", "abd") < 0, strcmp("b", "a") > 0);
    char *c = strchr(s, 'W'); printf("%s %s\n", c, strstr(s, "LO"));
    char buf[20]; strncpy(buf, "abcdefgh", 3); buf[3] = 0; puts(buf);
    int freq[26] = {0}; for (char *p = "banana"; *p; p++) freq[*p - 'a']++;
    for (int i = 0; i < 26; i++) if (freq[i]) printf("%c%d ", 'a' + i, freq[i]);
    putchar('\n');
}
