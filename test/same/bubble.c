#include <stdio.h>
void swap(int *a, int *b) { int t = *a; *a = *b; *b = t; }
void sort(int a[], int n) {
    for (int i = 0; i < n - 1; i++)
        for (int j = 0; j < n - i - 1; j++)
            if (a[j] > a[j + 1]) swap(&a[j], &a[j + 1]);
}
int main() {
    int a[] = {5, -3, 9, 0, 22, 1};
    int n = sizeof(a) / sizeof(a[0]);
    sort(a, n);
    for (int i = 0; i < n; i++) printf("%d%s", a[i], i == n - 1 ? "\n" : ", ");
    return 0;
}
