#include <stdio.h>
int main() {
    int n; double d; char c, name[20], line[40];
    printf("n? "); scanf("%d", &n); int a[n]; int sum = 0;
    for (int i = 0; i < n; i++) { scanf("%d", &a[i]); sum += a[i]; }
    scanf("%lf %c %19s", &d, &c, name); printf("%d %.2f %c %s\n", sum, d, c, name);
    getchar(); fgets(line, sizeof(line), stdin); printf("[%s]", line);
    int x, y; while (scanf("%d,%d", &x, &y) == 2) printf("(%d %d)", x, y); int k = scanf("%d", &x); printf(" %d\n", k);
}
