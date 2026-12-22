#include <stdio.h>
#define N 3
void mul(int a[N][N], int b[][N], int c[N][N]) {
    int i, j, k;
    for (i = 0; i < N; i++) for (j = 0; j < N; j++) { c[i][j] = 0; for (k = 0; k < N; k++) c[i][j] += a[i][k] * b[k][j]; }
}
int main() {
    int a[N][N] = {{1,2,3},{4,5,6},{7,8,9}}, b[3][3] = {{1}, {0, 1}, {0, 0, 2}}, c[N][N];
    mul(a, b, c);
    for (int i = 0; i < N; i++) { for (int j = 0; j < N; j++) printf("%4d", c[i][j]); printf("\n"); }
    int *p = &a[0][0]; printf("%d %d %lu\n", *(p + 4), *(*(a + 1) + 2), sizeof(a));
}
