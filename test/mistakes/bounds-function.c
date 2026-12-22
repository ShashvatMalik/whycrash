#include <stdio.h>
int sum(int a[], int n) {
    int s = 0;
    for (int i = n; i >= 0; i--)
        s += a[i]; // here: bounds
    return s;
}
int main() {
    int a[4] = {1, 2, 3, 4};
    printf("%d\n", sum(a, 4));
}
