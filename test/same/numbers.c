#include <stdio.h>
#include <math.h>
int main() {
    int a = 7, b = -2; unsigned int u = 3000000000u; char c = 200; short sh = 70000; long long big = 1LL << 40;
    printf("%d %d %d %d\n", a / b, a % b, -7 / 2, -7 % 2);
    printf("%u %d %d %lld\n", u, c, sh, big);
    printf("%d %d %d %d %d\n", a & 3, a | 8, a ^ 5, ~a, a << 3);
    printf("%d %u\n", -16 >> 2, u >> 4);
    float f = 0.1f; double d = 0.1;
    printf("%f %.10f %.10f %d\n", f, f, d, f == d);
    printf("%.2f %.0f %.0f %.0f %e %g %g\n", 2.675, 0.5, 1.5, 2.5, 12345.678, 0.0001, 1e10);
    printf("%d %d %c\n", 'A' + 1, (int)3.99, 65 + 2);
    printf("%.4f %.4f %.4f\n", sqrt(2), pow(2, 0.5), sin(1.0));
    printf("%d\n", (a > 3) + (b < 0) * 10);
    double avg = (double)a / 2; printf("%lf %5.1lf|%-8.3f|%+d\n", avg, avg, avg, a);
    printf("%d %lu %lu %lu\n", (int)sizeof(int), sizeof(double), sizeof(char), sizeof('a'));
    unsigned x = 0; x--; printf("%u\n", x);
    printf("%x %X %o %#x %08.3f %05d\n", 255, 255, 8, 255, 3.14159, -42);
    int i = 5; i += i++ * 0 + 2; i *= 3; i -= 1; i /= 2; i %= 7; printf("%d\n", i > 0);
    printf("%d\n", -1 < 1u);
}
