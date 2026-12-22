#include <stdio.h>
#include <string.h>
struct date { int d, m, y; };
typedef struct { char name[20]; float cg; struct date dob; int marks[3]; } Student;
Student make(const char *n, float cg) { Student s; strcpy(s.name, n); s.cg = cg; s.dob.d = 1; s.dob.m = 2; s.dob.y = 2005; for (int i = 0; i < 3; i++) s.marks[i] = i * 10; return s; }
void bump(Student *s) { s->cg += 0.5; s->marks[1]++; (*s).dob.y++; }
int main() {
    Student a[2] = {{"Asha", 8.5, {1, 1, 2004}, {1, 2, 3}}, {"Ravi", 7.25}};
    a[1] = make("Ravi K", 7);
    Student b = a[0]; bump(&b); bump(&a[1]);
    for (int i = 0; i < 2; i++) printf("%s %.2f %d/%d/%d %d\n", a[i].name, a[i].cg, a[i].dob.d, a[i].dob.m, a[i].dob.y, a[i].marks[1]);
    printf("%.2f %d %lu %lu\n", b.cg, b.marks[1], sizeof(Student), sizeof(struct date));
    struct { char c; int i; char d; double e; } pad; printf("%lu\n", sizeof pad);
    struct date dd = {.y = 1, .d = 5}; printf("%d %d %d\n", dd.d, dd.m, dd.y);
}
