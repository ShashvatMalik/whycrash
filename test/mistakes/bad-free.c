#include <stdlib.h>
int main() {
    int *a = malloc(4 * sizeof(int));
    a++;
    free(a); // here: bad-free
}
