#include <stdio.h>
#include <stdlib.h>
int counter() { static int c = 0; return ++c; }
int total = 5; int arr[4]; char *msg = "global";
int max(int *a, int n) { int *m = a; for (int *p = a; p < a + n; p++) if (*p > *m) m = p; return m - a; }
int main() {
    int x = 10, *p = &x, **q = &p; **q = 20; *p += 5; printf("%d %d\n", x, *p == **q);
    int a[5] = {3, 9, 4, 9, 1}; printf("%d %ld\n", max(a, 5), &a[4] - &a[1]);
    int *b = a + 2; printf("%d %d %d\n", b[-1], *(b + 1), 2[a]); printf("%d ", *b++); printf("%d\n", *b); printf("%d\n", ++*b);
    counter(); counter(); printf("%d %d %d %s\n", counter(), total, arr[3], msg);
    int **g = malloc(3 * sizeof(int *)); for (int i = 0; i < 3; i++) { g[i] = calloc(4, sizeof(int)); for (int j = 0; j <= i; j++) g[i][j] = i * j + 1; }
    for (int i = 0; i < 3; i++) { for (int j = 0; j < 4; j++) printf("%d ", g[i][j]); free(g[i]); } free(g); printf("\n");
    int *v = malloc(2 * sizeof(int)); v[0] = 1; v[1] = 2; v = realloc(v, 4 * sizeof(int)); v[3] = 7; printf("%d %d %d\n", v[0], v[1], v[3]); free(v);
    char s[] = "pointer"; char *e = s; while (*e) e++; while (e-- > s) putchar(*e); putchar('\n');
    void *vp = &x; printf("%d\n", *(int *)vp);
}
