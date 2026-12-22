#include <stdio.h>
#include <string.h>
struct p { char n[8]; int v; };
int main() { int a[] = {4, 2, 8, 1}, b[4]; memcpy(b, a, sizeof(a)); memmove(b + 1, b, 2 * sizeof(int)); for (int i = 0; i < 4; i++) printf("%d ", b[i]);
  struct p x = {"ab", 3}, y; memcpy(&y, &x, sizeof x); printf("%s %d\n", y.n, y.v); char s[10]; memset(s, '-', 9); s[9] = 0; puts(s); }
