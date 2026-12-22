#include <stdlib.h>
int main() {
    int *a = malloc(4 * sizeof(int));
    int *b = a;
    free(a);
    free(b); // here: double-free
}
