#include <stdio.h>
#include <string.h>
int main() {
    char s[] = "BITS";
    strcat(s, " Pilani"); // here: bounds
    printf("%s\n", s);
}
