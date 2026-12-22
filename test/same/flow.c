#include <stdio.h>
enum day { MON, TUE = 5, WED };
int main() {
    for (int i = 0; i < 8; i++) {
        switch (i) { case 0: printf("zero "); break; case 1: case 2: printf("small "); case 3: printf("fall "); break; case WED: printf("wed "); break; default: printf("d%d ", i); }
        if (i == 6) continue; if (i == 7) break; printf("| ");
    }
    int n = 10; do { printf("%d ", n); n -= 3; } while (n > 0); printf("\n");
    int i, j; for (i = 0, j = 10; i < j; i++, j--) ; printf("%d %d\n", i, j);
    int x = 3; int r = x > 2 && x < 5 || x == 9; printf("%d %d\n", r, !r);
    int z = 0; if (z != 0 && 10 / z > 1) printf("no"); else printf("safe\n");
    while (1) { if (++z > 4) break; } printf("%d\n", z);
    z++; ++z; printf("%d\n", z);
    for (int k = 0; k < 3; k++) { int k2 = k * k; { int k2 = 9; printf("%d", k2); } printf("%d ", k2); } printf("\n");
}
