#include <stdio.h>
#include <stdlib.h>
struct node { int data; struct node *next; };
int main() {
    struct node *head = malloc(sizeof(struct node));
    head->data = 1;
    head->next = NULL;
    struct node *p = head;
    while (p->data != 7) // here: null
        p = p->next;
    free(head);
}
