#include <stdio.h>
int main() {
    char s[3];
    s[0] = 'a';
    s[1] = 'b';
    s[2] = 'c';
    printf("%s\n", s); // here: no-terminator
}
