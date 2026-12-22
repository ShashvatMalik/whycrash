#include <stdlib.h>
int main() {
    int a[4];
    int *p = a;
    free(p); // here: bad-free
}
