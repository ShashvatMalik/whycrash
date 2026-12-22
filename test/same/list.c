#include <stdio.h>
#include <stdlib.h>
typedef struct node {
    int data;
    struct node *next;
} Node;

Node *push(Node *head, int v) {
    Node *n = (Node *)malloc(sizeof(Node));
    n->data = v;
    n->next = head;
    return n;
}

Node *reverse(Node *head) {
    Node *before = NULL;
    while (head) {
        Node *after = head->next;
        head->next = before;
        before = head;
        head = after;
    }
    return before;
}

void delete(Node **link, int v) {
    while (*link) {
        if ((*link)->data == v) {
            Node *t = *link;
            *link = t->next;
            free(t);
            return;
        }
        link = &(*link)->next;
    }
}

int main(void) {
    Node *h = NULL;
    for (int i = 1; i <= 5; i++) h = push(h, i * i);
    h = reverse(h);
    delete(&h, 1);
    delete(&h, 16);
    delete(&h, 100);
    for (Node *p = h; p != NULL; p = p->next) printf("%d -> ", p->data);
    printf("NULL\n");
    while (h) {
        Node *t = h;
        h = h->next;
        free(t);
    }
}
