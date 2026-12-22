#include <stdio.h>
int main() {
    char *s = "hello";
    s[0] = 'H'; // here: string-literal
    printf("%s\n", s);
}
