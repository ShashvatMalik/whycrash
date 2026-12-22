#include <stdio.h>
#include <stdlib.h>
struct node { int data; struct node *next; };
int main() {
    struct node *h = NULL;
    for (int i = 0; i < 3; i++) {
        struct node *n = malloc(sizeof(struct node));
        n->data = i;
        n->next = h;
        h = n;
    }
    while (h != NULL) {
        free(h);
        h = h->next; // here: use-after-free
    }
}
