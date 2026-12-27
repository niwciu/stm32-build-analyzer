/* SPDX-License-Identifier: MIT; synthetic STM32G474RE build-analyzer fixture. */
#include <stdint.h>
extern uint32_t __stack_top;
extern uint32_t __data_start, __data_end, __data_load, __bss_start, __bss_end;
void Reset_Handler(void);
__attribute__((section(".isr_vector"), used)) const uintptr_t vector[] = {
    (uintptr_t)&__stack_top, (uintptr_t)Reset_Handler
};
volatile uint32_t counter = 0x12345678;
volatile uint32_t samples[8];
__attribute__((noinline)) uint32_t increment(uint32_t value) { return value + 1U; }
__attribute__((noreturn)) void Reset_Handler(void) {
    for (uint32_t *p=&__data_start, *q=&__data_load; p<&__data_end;) *p++=*q++;
    for (uint32_t *p=&__bss_start; p<&__bss_end;) *p++=0U;
    for (;;) { counter=increment(counter); samples[counter & 7U]=counter; }
}
