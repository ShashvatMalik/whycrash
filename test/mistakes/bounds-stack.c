#include <stdio.h>
int main() {
    int marks[5], sum = 0;
    for (int i = 0; i <= 5; i++)
        marks[i] = i * 10; // here: bounds
    for (int i = 0; i < 5; i++) sum += marks[i];
    printf("%d\n", sum);
}
