#include <stdio.h>
int *make() {
    int a[3] = {1, 2, 3};
    int *p = a;
    return p;
}
int main() {
    int *p = make();
    printf("%d\n", p[0]); // here: dangling
}
