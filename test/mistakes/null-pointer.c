#include <stdio.h>
void set(int *p) {
    *p = 5; // here: null
}
int main() {
    int *q = NULL;
    set(q);
    printf("%d\n", *q);
}
