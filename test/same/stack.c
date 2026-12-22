#include <stdio.h>
#include <string.h>
#define SIZE 100
struct stack { char data[SIZE]; int top; };
void init(struct stack *s) { s->top = -1; }
int empty(struct stack *s) { return s->top == -1; }
void push(struct stack *s, char c) { s->data[++s->top] = c; }
char pop(struct stack *s) { return s->data[s->top--]; }
int balanced(char *e) {
    struct stack s; init(&s);
    for (int i = 0; i < (int)strlen(e); i++) {
        char c = e[i];
        if (c == '(' || c == '[' || c == '{') push(&s, c);
        else if (c == ')' || c == ']' || c == '}') {
            if (empty(&s)) return 0;
            char o = pop(&s);
            if ((c == ')' && o != '(') || (c == ']' && o != '[') || (c == '}' && o != '{')) return 0;
        }
    }
    return empty(&s);
}
int main() { char *t[] = {"(a+b)*[c]", "((a)", "{(})", ""}; for (int i = 0; i < 4; i++) printf("\"%s\" %s\n", t[i], balanced(t[i]) ? "yes" : "no"); return 3; }
