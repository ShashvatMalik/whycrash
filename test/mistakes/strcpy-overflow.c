#include <stdio.h>
#include <string.h>
int main() {
    char name[5];
    strcpy(name, "Shyam"); // here: bounds
    printf("%s\n", name);
}
