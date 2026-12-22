#include <stdio.h>
void hanoi(int n, char a, char b, char c) { if (n == 0) return; hanoi(n - 1, a, c, b); printf("%c%c ", a, c); hanoi(n - 1, b, a, c); }
int gcd(int a, int b) { return b ? gcd(b, a % b) : a; }
long fact(int n) { return n <= 1 ? 1 : n * fact(n - 1); }
int fib(int n);
void perm(char *s, int l) { if (!s[l]) { printf("%s ", s); return; } for (int i = l; s[i]; i++) { char t = s[l]; s[l] = s[i]; s[i] = t; perm(s, l + 1); t = s[l]; s[l] = s[i]; s[i] = t; } }
int even(int n); int odd(int n) { return n == 0 ? 0 : even(n - 1); } int even(int n) { return n == 0 ? 1 : odd(n - 1); }
int main() { hanoi(3, 'A', 'B', 'C'); printf("\n%d %ld %d\n", gcd(48, 36), fact(20), fib(15)); char s[] = "abc"; perm(s, 0); printf("\n%d\n", even(10)); }
int fib(int n) { static int calls = 0; calls++; if (n < 2) return n; return fib(n - 1) + fib(n - 2); }
