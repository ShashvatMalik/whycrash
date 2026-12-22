#include <stdio.h>
#include <stdbool.h>
#define MAX 60
#define SQ(x) ((x) * (x))
#define MIN(a, b) ((a) < (b) ? (a) : (b))
#define BAD(x) x * x
bool prime(int n) { if (n < 2) return false; for (int i = 2; i * i <= n; i++) if (n % i == 0) return false; return true; }
int main(int argc, char *argv[]) {
    int sieve[MAX + 1]; for (int i = 0; i <= MAX; i++) sieve[i] = 1; sieve[0] = sieve[1] = 0;
    for (int i = 2; SQ(i) <= MAX; i++) if (sieve[i]) for (int j = i * i; j <= MAX; j += i) sieve[j] = 0;
    int same = 1; for (int i = 0; i <= MAX; i++) { if (sieve[i]) printf("%d ", i); if (sieve[i] != prime(i)) same = 0; }
    printf("\n%s %d %d %d\n", same ? "same" : "different", SQ(3 + 1), MIN(SQ(2), 7), BAD(1 + 2));
}
