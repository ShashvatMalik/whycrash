#include <stdio.h>
#include <stdlib.h>
int main() {
    int n = 5;
    int *a = malloc(n);
    for (int i = 0; i < n; i++)
        a[i] = i; // here: bounds
    printf("%d\n", a[0]);
    free(a);
}
