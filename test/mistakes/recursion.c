#include <stdio.h>
int fact(int n) {
    return n * fact(n - 1); // here: recursion
}
int main() {
    printf("%d\n", fact(5));
}
