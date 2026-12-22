#include <stdio.h>
int main() {
    int a[5] = {5, 2, 4, 1, 3};
    for (int i = 1; i < 5; i++) {
        int key = a[i], j = i - 1;
        while (a[j] > key) { // here: bounds
            a[j + 1] = a[j];
            j--;
        }
        a[j + 1] = key;
    }
    printf("%d\n", a[0]);
}
