/* SPDX-License-Identifier: MIT. Minimal STM32G474RE FLASH 512K, SRAM1+2 96K. No CCM. */
ENTRY(Reset_Handler)
MEMORY
{
 FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 512K
 RAM (rwx) : ORIGIN = 0x20000000, LENGTH = 96K
}
__stack_top = ORIGIN(RAM) + LENGTH(RAM);
SECTIONS
{
 .isr_vector : { KEEP(*(.isr_vector)) } > FLASH
 .text : { *(.text*) *(.rodata*) } > FLASH
 .ARM.exidx : { *(.ARM.exidx*) } > FLASH
 .data : { . = ALIGN(4); __data_start = .; *(.data*); . = ALIGN(4); __data_end = .; } > RAM AT> FLASH
 __data_load = LOADADDR(.data);
 .bss (NOLOAD) : { . = ALIGN(4); __bss_start = .; *(.bss*) *(COMMON); . = ALIGN(4); __bss_end = .; } > RAM
}
