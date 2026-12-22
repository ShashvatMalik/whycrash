#include <stdio.h>
#include <stdlib.h>
struct tree {
    int key;
    struct tree *left, *right;
};

struct tree *insert(struct tree *t, int k) {
    if (t == NULL) {
        t = malloc(sizeof *t);
        t->key = k;
        t->left = t->right = NULL;
        return t;
    }
    if (k < t->key) t->left = insert(t->left, k);
    else if (k > t->key) t->right = insert(t->right, k);
    return t;
}

int height(struct tree *t) {
    if (!t) return 0;
    int l = height(t->left), r = height(t->right);
    return 1 + (l > r ? l : r);
}

void inorder(struct tree *t) {
    if (!t) return;
    inorder(t->left);
    printf("%d ", t->key);
    inorder(t->right);
}

int main() {
    int v[] = {50, 30, 70, 20, 40, 60, 80, 30};
    struct tree *root = NULL;
    for (int i = 0; i < 8; ++i) root = insert(root, v[i]);
    inorder(root);
    printf("\nheight %d\n", height(root));
    return 0;
}
